"""Everything Grumpy Adam and Captain Sunny do: moods, rum, man overboard, picking sides, the mutiny and the leaderboard.

The same rules as the Next.js backend (app/api/chat/route.ts), in Python. Both versions use the same database table,
the same prompts (prompt.md and sunny.md) and the same settings (.env), so they show the same chats.
"""

import os
import random
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import psycopg
import regex
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parent.parent  # the project folder: prompts, faces and .env live there


def setting(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"The setting {name} is missing")
    return value


# The two captains. A message's "captain" says who wrote an answer; Adam if it is missing.
CAPTAINS = {
    "adam": {"name": "Grumpy Adam", "prompt": ROOT / "prompt.md"},
    "sunny": {"name": "Captain Sunny", "prompt": ROOT / "sunny.md"},
}


def captain_of(m: dict):
    return m.get("captain") or "adam" if m["role"] == "assistant" else None


# Bribe the captain: once per chat you can give Adam a rum. He drinks it, and his mood drops by one step.
RUM = "🥃 gives Adam a glass of rum"

# Man overboard: in a storm, Adam throws silly questions overboard, and that calms him down one step. Anything else, like
# an insult, a joke or news, he answers, shouting. Whether it is a silly question, the model decides first, on its own:
# asked inside Adam's answer, it threw everything overboard.
JUDGE = """Sort a chat message into one of three kinds. Answer with the kind only.

SILLY: a naive or absurd question that shows the person knows nothing about boats, sailing, water or weather. Examples: "Can I park my boat on the lake?", "Do sails need batteries?", "Is the lake deep enough for a submarine?", "Can I sail with an umbrella?", "Do fish get wet?"
REAL: a sensible question, about sailing or anything else, or a question about what someone said. Examples: "When should I reef?", "Which side is port?", "Is this app in Python?", "Want a rum?", "What do you mean by that?"
OTHER: anything that is not a question: insults, jokes, news, small talk, statements. Examples: "You suck!", "Enrico is here.", "We're a good team."
"""
OVERBOARD = [
    "Didn't like that one. Over the side it goes. Ask something better.",
    "Splash. Your question is feeding the fish now. Try again, landlubber.",
    "Man overboard! And no, I'm not turning the boat around.",
    "That question just walked the plank. Next.",
    "I threw it in the lake. The perch don't want it either.",
    "Overboard. Ah, that felt good. Now ask something a sailor would ask.",
]

# Adam gets the last word: after Sunny's answer, he sometimes snaps back with one short line. The angrier, the likelier.
JAB_CHANCE = [0, 0.15, 0.3, 0.45, 0.6, 0.7]
JAB = "\n\nCaptain Sunny has just answered after you. Snap back at him, not at the person: one short sentence, at most 12 words. No facts, no advice, no mood tag."

# Mutiny: side with Sunny three times in a row, and Sunny takes the helm until somebody gives Adam a rum.
MUTINY_VOTES = 3
SUNNY_AT_THE_HELM = "\n\nMutiny! The crew sided with you, and you have taken the helm from Grumpy Adam. You answer the question first now, proud and a little drunk with power, and Adam sulks below deck."
ADAM_BELOW_DECK = "\n\nMutiny: the crew sided with Captain Sunny, and he has taken your helm. You sulk below deck. Mutter one short line about Sunny's answer, at most 12 words. No mood tag."
BACK_AT_THE_HELM = "\n\nThe rum got you back: you have just taken the helm back from Captain Sunny after his mutiny. Enjoy it."


def mutiny_of(messages: list) -> bool:
    streak = 0
    for m in messages:
        if m.get("rum"):
            streak = 0  # the rum ends a mutiny, and starts the count again
        elif m.get("vote") == "sunny":
            streak += 1
        elif m.get("vote") == "adam":
            streak = 0
    return streak >= MUTINY_VOTES


# Adam's mood, from 1 (fair winds) to 5 (storm). The last answer with a mood has the chat's mood. A new chat starts at 2.
START_MOOD = 2
MOODS = ["", "fair winds", "a light breeze", "choppy", "a gale", "a storm"]  # prompt.md says how he behaves in each


def mood_of(messages: list) -> int:
    return next((m["mood"] for m in reversed(messages) if m.get("mood")), START_MOOD)


def mood_note(mood: int, whose: str = "Adam's") -> str:
    return f"\n\n{whose} mood right now (only for you, never write it): {mood} of 5, {MOODS[mood]}."


# The model ends Adam's answer with "[mood: N]": how much the question annoyed him. We cut it off and move his mood
# half way towards it. Small models write it sloppily, so the tag only has to start a line or follow a "[" or "(".
MOOD_TAG = regex.compile(r"(?:^|[\[(])[\s*_]*mood[\s*_]*[:=]?[\s*_]*([1-5])(?!\d)[\s*_]*[\])]?", regex.I | regex.M)
FINE_START = regex.compile(r"^(?:listen|look|note|rule|fact|tip|warning|remember|answer|lesson|truth|first|so|well)$", regex.I)
THINKING = regex.compile(r"<think>.*?</think>", regex.I | regex.S)


def read_mood(raw: str, before: int):
    text = THINKING.sub("", raw)  # a model that thinks out loud: only its answer counts
    ratings = [int(match.group(1)) for match in MOOD_TAG.finditer(text)]
    content = tidy(text)
    if not ratings:
        return content, before
    rating, half_way = ratings[-1], (before + ratings[-1]) / 2  # round towards the rating: every mood can be reached
    return content, int(half_way) if rating < before else -int(-half_way // 1)


def no_emojis(text: str) -> str:
    """Adam never uses emojis, whatever the model thinks."""
    text = regex.sub(r"\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*", "", text)
    return regex.sub(r"[ \t]{2,}", " ", text).strip()


def tidy(text: str) -> str:
    """What a captain wrote, without what is not for the chat. Also run on saved answers, so older ones are tidy too."""
    text = THINKING.sub("", text)
    text = MOOD_TAG.sub("", text)
    text = regex.sub(r"[\[(]\s*mood\b[^\])\n]{0,12}[\])]", "", text, flags=regex.I)  # a broken tag, like "(Mood: N)"
    text = regex.sub(r"^\s*mood\s*[:=]\s*\S{0,3}\s*$", "", text, flags=regex.I | regex.M)  # or "Mood: N" on its own line
    text = regex.sub(r"^.*your mood right now.*$", "", text, flags=regex.I | regex.M)  # he repeated the note on his mood
    text = regex.sub(r"(?:\d\s*)?of 5, (?:fair winds|a light breeze|choppy|a gale|a storm)[^\n]*", "", text, flags=regex.I)
    text = regex.sub(r"^\s*[1-5] of 5\b[.!]?\s*|\s*\b[1-5] of 5[.!]?\s*$", "", text, flags=regex.I | regex.M)  # or just "3 of 5"
    text = regex.sub(r"\[[^\]\n]{0,20}\]", "", text)  # any other short tag in brackets, like "[0]", "[zoor: 0]" or "[Sad]"
    text = regex.sub(r"([.!?])\s+[0-5]\s*\Z", r"\1", text)  # or a lone number after the last sentence
    text = regex.sub(r"\A\s*(?:grumpy adam|captain sunny)\s*:\s*", "", text, flags=regex.I)  # a name in front
    text = regex.sub(r"\A\s*([\p{L}'-]{2,20}):\s+", lambda m: m.group(0) if FINE_START.match(m.group(1)) else "", text)
    text = regex.sub(r"[ \t]{2,}", " ", text)  # the gaps the tags left
    return regex.sub(r"\n{3,}", "\n\n", text).strip()


def shown(m: dict) -> dict:
    """A message as the page shows it: answers tidied, and Adam's without emojis."""
    if m["role"] != "assistant":
        return m
    content = tidy(m["content"])
    return {**m, "content": no_emojis(content) if captain_of(m) == "adam" else content}


# The database: one table, a row is one chat with all its messages and the GitHub name of its owner.
def db(sql: str, values: tuple = ()) -> list:
    with psycopg.connect(setting("DATABASE_URL"), row_factory=dict_row, autocommit=True) as connection:
        rows = connection.execute(sql, values)
        return rows.fetchall() if rows.description else []


def prepare_database():
    db("CREATE TABLE IF NOT EXISTS chats (id SERIAL PRIMARY KEY, title TEXT NOT NULL, messages JSONB NOT NULL)")
    db("ALTER TABLE chats ADD COLUMN IF NOT EXISTS owner TEXT")


def my_chats(user: str) -> list:
    return db("SELECT * FROM chats WHERE owner = %s ORDER BY id DESC", (user,))


def my_chat(chat_id: int, user: str) -> dict:
    rows = db("SELECT * FROM chats WHERE id = %s AND owner = %s", (chat_id, user))
    if not rows:
        raise Trouble("That's not your boat, or it sank already")
    return rows[0]


def add_messages(chat_id: int, user: str, added: list) -> dict:
    return db("UPDATE chats SET messages = messages || %s WHERE id = %s AND owner = %s RETURNING *", (Jsonb(added), chat_id, user))[0]


class Trouble(Exception):
    """Something went wrong, in words for the person at the keyboard."""


# The provider's models: asked once, then kept. The model from the settings comes first: it is the standard one.
# Models that cannot chat are left out. The provider does not answer? Then only the standard one, and again in a minute.
NO_CHAT = regex.compile(r"embed|whisper|tts|dall-e|moderation|rerank", regex.I)
_models = {"list": None, "until": 0.0}


def list_models() -> list:
    if _models["list"] and time.time() < _models["until"]:
        return _models["list"]
    standard = setting("LLM_MODEL")
    only = [i.strip() for i in os.environ.get("LLM_MODELS", "").split(",") if i.strip()]
    if only:  # LLM_MODELS set: only those, and the provider is not asked
        _models.update(list=[standard, *[i for i in only if i != standard]], until=float("inf"))
        return _models["list"]
    try:
        response = httpx.get(f"{setting('LLM_BASE_URL')}/models", headers={"Authorization": f"Bearer {setting('LLM_API_KEY')}"}, timeout=5)
        response.raise_for_status()
        ids = [model["id"] for model in response.json()["data"]]
        _models.update(list=[standard, *sorted(i for i in ids if i != standard and not NO_CHAT.search(i))], until=float("inf"))
    except Exception as error:  # noqa: BLE001 - whatever went wrong, the standard model still works
        print(f"Could not list the models ({error}), using only {standard}")
        _models.update(list=[standard], until=time.time() + 60)
    return _models["list"]


def chosen_model(model: str | None) -> str:
    available = list_models()
    return model if model in available else available[0]  # only a model from the list


def ask_model(messages: list, captain: str, model: str, extra: str = "") -> str:
    """Asks the model as one of the captains. His own answers are his; everything else comes with the name of who said it."""
    prompt = CAPTAINS[captain]["prompt"].read_text(encoding="utf-8") + extra
    name = CAPTAINS[captain]["name"]

    def said(m):
        return m.get("name") if m["role"] == "user" else CAPTAINS[captain_of(m)]["name"]

    conversation = [{"role": "system", "content": prompt}]
    for m in messages:
        if m.get("overboard"):
            continue
        if captain_of(m) == captain:
            conversation.append({"role": "assistant", "content": tidy(m["content"])})
        else:
            conversation.append({"role": "user", "content": f"{said(m)}: {tidy(m['content']) if m['role'] == 'assistant' else m['content']}"})
    try:
        response = httpx.post(
            f"{setting('LLM_BASE_URL')}/chat/completions",
            headers={"Authorization": f"Bearer {setting('LLM_API_KEY')}"},
            json={
                "model": model,
                "reasoning_effort": "none",  # answer right away: a small model on a laptop thinks for a minute
                "temperature": 0.8,  # some surprise in the words, but not so much that a small model rambles
                "frequency_penalty": 0.4,  # and fewer of the same words again
                "messages": conversation,
            },
            timeout=300,
        )
    except httpx.HTTPError as error:  # the model cannot be reached at all
        print(f"The model could not be reached: {error}")
        raise Trouble(f"{name}'s radio is dead: the model cannot be reached. Try again in a minute.") from error
    if response.status_code >= 400:  # the details go to the log, a sentence a person understands to the page
        print(f"The model answered with status {response.status_code}: {response.text[:300]}")
        raise Trouble(model_trouble(name, response.status_code))
    return response.json()["choices"][0]["message"].get("content") or ""


def model_trouble(name: str, status: int) -> str:
    if status in (401, 403):
        return f"{name} lost his voice: the model key does not work. Tell the owner of this app."
    if status == 404:
        return f"{name} does not know that model. Pick another one next to the message box."
    if status == 429:
        return f"{name} needs a breather: too many questions at once. Try again in a minute."
    return f"{name}'s radio is down: the model did not answer (status {status}). Try again in a minute."


def is_silly(message: str, model: str) -> bool:
    try:
        response = httpx.post(
            f"{setting('LLM_BASE_URL')}/chat/completions",
            headers={"Authorization": f"Bearer {setting('LLM_API_KEY')}"},
            json={"model": model, "temperature": 0, "reasoning_effort": "none",
                  "messages": [{"role": "system", "content": JUDGE}, {"role": "user", "content": f"Message: {message}"}]},
            timeout=120,
        )
        response.raise_for_status()
        kind = THINKING.sub("", response.json()["choices"][0]["message"].get("content") or "")
        return "silly" in kind[:20].lower()
    except (httpx.HTTPError, KeyError, ValueError):
        return False  # no verdict: Adam answers


def answer_this(question: dict) -> str:
    """What the captain should answer: a small model easily loses the thread, so it gets the message spelled out."""
    if question.get("rum"):
        return f"\n\n{question['name']} has just given you a glass of rum."
    return f'\n\nThe newest message is from {question["name"]}. Answer exactly this: "{question["content"]}"'


def reply_to_this(question: dict | None, adam: dict) -> str:
    if not question:
        return ""
    what = f"{question['name']} has just given Adam a glass of rum" if question.get("rum") else f'{question["name"]} wrote: "{question["content"]}"'
    return f'\n\n{what}\nGrumpy Adam answered: "{tidy(adam["content"])}"\nNow you: talk to {question["name"]}.'


def words(text: str) -> set:
    return set(regex.findall(r"\p{L}+", text.lower()))


def repeats(answer: str, messages: list, captain: str) -> bool:
    """Did the captain say this already in this chat? Same words for the most part counts."""
    mine = words(answer)
    if len(mine) < 3:
        return False
    for m in messages:
        if captain_of(m) == captain:
            theirs = words(tidy(m["content"]))
            if len(mine & theirs) / max(1, min(len(mine), len(theirs))) > 0.7:
                return True
    return False


def ask_fresh(messages: list, captain: str, model: str, extra: str) -> str:
    """Asks the model, and once more if the captain only repeated himself."""
    answer = ask_model(messages, captain, model, extra)
    if not repeats(tidy(answer), messages, captain):
        return answer
    print(f"{CAPTAINS[captain]['name']} repeated himself, asking once more")
    return ask_model(messages, captain, model, extra + "\n\nYou almost repeated something you said earlier in this chat. Say something new, about this message.")


def real_words(text: str) -> bool:
    """A comeback is a few real words, not leftovers like "3 of 5"."""
    return len(regex.findall(r"\p{L}{2,}", text)) >= 3


def now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ask(chat_id: int | None, user: str, model: str, message: str = "", rum: bool = False) -> dict:
    """A question (or a rum) for Adam. Answers with the saved chat. In a mutiny, Sunny answers and Adam mutters."""
    before = my_chat(chat_id, user)["messages"] if chat_id else []
    if rum and not before:
        raise Trouble("Adam drinks with people he knows. Ask him something first")
    mutiny = mutiny_of(before)
    if rum and any(m.get("rum") for m in before) and not mutiny:
        raise Trouble("Adam already had his rum in this chat")
    at = now()
    question = {"role": "user", "name": user, "content": RUM, "rum": True, "at": at} if rum else {"role": "user", "name": user, "content": message, "at": at}

    if mutiny and not rum:  # Sunny at the helm: he answers, Adam mutters from below deck
        cheer = tidy(ask_fresh([*before, question], "sunny", model, SUNNY_AT_THE_HELM + answer_this(question)))
        sunny_answer = {"role": "assistant", "captain": "sunny", "content": cheer or "Aye aye, me! Ask me anything, sailor!", "at": at}
        mutter = no_emojis(tidy(ask_fresh([*before, question, sunny_answer], "adam", model,
                                          ADAM_BELOW_DECK + f'\n\n{user} asked: "{message}"\nSunny answered: "{sunny_answer["content"]}"')))
        added = [question, sunny_answer, *([{"role": "assistant", "content": mutter, "jab": True, "at": at}] if real_words(mutter) else [])]
        return add_messages(chat_id, user, added)

    mood = max(1, mood_of(before) - 1) if rum else mood_of(before)
    back = BACK_AT_THE_HELM if rum and mutiny else ""
    if not rum and mood == 5 and is_silly(message, model):  # a silly question in a storm: over the side it goes
        question["overboard"] = True
        answer = {"role": "assistant", "content": random.choice(OVERBOARD), "mood": 4, "overboard": True, "at": at}
    else:
        content, new_mood = read_mood(ask_fresh([*before, question], "adam", model, back + mood_note(mood, "Your") + answer_this(question)), mood)
        answer = {"role": "assistant", "content": no_emojis(content) or "Hmpf. Ask me something better.", "mood": mood if rum else new_mood, "at": at}

    if chat_id:
        return add_messages(chat_id, user, [question, answer])
    return db("INSERT INTO chats (title, messages, owner) VALUES (%s, %s, %s) RETURNING *", (message[:60], Jsonb([question, answer]), user))[0]


def sunny_can_answer(messages: list) -> bool:
    """Sunny answers Adam's newest answer, once. Not after a message went overboard, and not after Adam's jab."""
    last = messages[-1] if messages else None
    return bool(last) and captain_of(last) == "adam" and not last.get("overboard") and not last.get("jab")


def sunny_speaks(chat_id: int, user: str, model: str) -> dict:
    messages = my_chat(chat_id, user)["messages"]
    if not sunny_can_answer(messages):
        raise Trouble("Captain Sunny has nothing to say right now")
    mood = mood_of(messages)
    question = next((m for m in reversed(messages) if m["role"] == "user"), None)
    cheer = tidy(ask_fresh(messages, "sunny", model, mood_note(mood) + reply_to_this(question, messages[-1])))  # he sees how angry Adam is
    if not cheer:
        raise Trouble("Captain Sunny is lost for words")
    at = now()
    sunny_answer = {"role": "assistant", "captain": "sunny", "content": cheer, "at": at}
    added = [sunny_answer]
    if random.random() < JAB_CHANCE[mood]:  # Adam gets the last word. If the model fails, Sunny's answer still counts
        try:
            jab = no_emojis(tidy(ask_fresh([*messages, sunny_answer], "adam", model, JAB + f'\n\nSunny said: "{cheer}"')))
        except Trouble:
            jab = ""
        if real_words(jab):
            added.append({"role": "assistant", "content": jab, "jab": True, "at": at})
    return add_messages(chat_id, user, added)


def sunnys_answer_index(messages: list):
    """Where Sunny's newest answer is: the last message, or the one before Adam's jab."""
    i = len(messages) - 2 if messages and messages[-1].get("jab") else len(messages) - 1
    return i if i >= 0 and messages[i].get("captain") == "sunny" else None


def can_pick(messages: list) -> bool:
    i = sunnys_answer_index(messages)
    return i is not None and not messages[i].get("vote") and not mutiny_of(messages)


def pick_side(chat_id: int, user: str, vote: str) -> dict:
    """Who is right? Sunny: Adam gets one step grumpier. Adam: he calms down one step."""
    if vote not in ("adam", "sunny"):
        raise Trouble("Pick Adam or Sunny")
    messages = my_chat(chat_id, user)["messages"]
    if not can_pick(messages):
        raise Trouble("There is nothing to pick a side on right now")
    i, mood = sunnys_answer_index(messages), mood_of(messages)
    messages[i] = {**messages[i], "vote": vote, "mood": min(5, mood + 1) if vote == "sunny" else max(1, mood - 1), "at": now()}
    return db("UPDATE chats SET messages = %s WHERE id = %s AND owner = %s RETURNING *", (Jsonb(messages), chat_id, user))[0]


def delete(chat_id: int, user: str):
    if not db("DELETE FROM chats WHERE id = %s AND owner = %s RETURNING id", (chat_id, user)):
        raise Trouble("That's not your boat, or it sank already")


def leaderboard() -> dict:
    """The last 7 days, over everybody's chats: who made Adam angriest, and who calmed him down most.

    Every change of Adam's mood counts: up is angry, down is calm. A message thrown overboard counts as angry.
    Only names and numbers leave here, never what anybody wrote.
    """
    since = datetime.now(timezone.utc) - timedelta(days=7)
    scores: dict = {}
    for row in db("SELECT owner, messages FROM chats WHERE owner IS NOT NULL"):
        score = scores.setdefault(row["owner"], {"name": row["owner"], "angry": 0, "overboard": 0, "calm": 0})
        mood = START_MOOD
        for m in row["messages"]:
            if not m.get("mood"):
                continue
            change, mood = m["mood"] - mood, m["mood"]
            if not m.get("at") or datetime.fromisoformat(m["at"].replace("Z", "+00:00")) < since:
                continue  # too old, or from before there were times
            if m.get("overboard"):
                score["overboard"] += 1
            elif change > 0:
                score["angry"] += change
            else:
                score["calm"] -= change
    everyone = list(scores.values())
    return {
        "angriest": sorted([s for s in everyone if s["angry"] or s["overboard"]], key=lambda s: (-s["angry"], -s["overboard"]))[:5],
        "calmest": sorted([s for s in everyone if s["calm"]], key=lambda s: -s["calm"])[:5],
    }

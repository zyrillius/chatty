// The only JavaScript of the Python app, besides htmx: open and close windows, and keep the newest message in view.
function settle() {
  document.querySelector(".messages .end")?.scrollIntoView();
  for (const dialog of document.querySelectorAll("dialog[data-open]:not([open])")) dialog.showModal(); // the leaderboard
}
document.addEventListener("DOMContentLoaded", settle);
document.addEventListener("htmx:afterSettle", settle);
// A click on the dark area around a window closes it, like Escape does
document.addEventListener("click", (event) => { if (event.target.tagName === "DIALOG") event.target.close(); });
// The leaderboard is fetched new every time: when it closes, it goes
document.addEventListener("close", (event) => { if (event.target.matches?.("dialog[data-remove]")) event.target.remove(); }, true);

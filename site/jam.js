// Shows the code from the address, such as /jam/ABCD-2345. The same letters as in src/lib/jam/protocol.ts.
const typed = location.pathname.replace(/^\/jam\/?/, "");
const code = typed.replace(/[-\s]/g, "").toUpperCase();
const title = document.getElementById("title");
const lead = document.getElementById("lead");

if (/^[2-9A-HJ-NP-Z]{8}$/.test(code)) {
  const shown = `${code.slice(0, 4)}-${code.slice(4)}`;
  title.textContent = "You're invited to a Jam";
  lead.textContent = "A friend wants to listen to music with you. In a Jam, everyone hears the same song at the same time.";
  document.getElementById("code").textContent = shown;
  document.getElementById("codeCard").hidden = false;
  document.getElementById("steps").hidden = false;
  document.getElementById("stepsTitle").hidden = false;
  // A guest account on the friend's music server. Browsers never send this part to a website, and it isn't shown here either.
  const account = /^#s=[\w-]{1,3900}$/.test(location.hash) ? location.hash : "";
  document.getElementById("open").href = `glint://jam/${shown}${account}`;
  document.getElementById("server").hidden = !account;

  const button = document.getElementById("copy");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(shown);
      button.textContent = "Copied";
    } catch {
      // Select it instead, so it can be copied by hand
      getSelection().selectAllChildren(document.getElementById("code"));
      const touch = matchMedia("(pointer: coarse)").matches;
      button.textContent = touch ? "Hold the code to copy" : /Mac/.test(navigator.platform) ? "Press ⌘C to copy" : "Press Ctrl+C to copy";
    }
    setTimeout(() => (button.textContent = "Copy code"), 2500);
  });
} else if (typed) {
  title.textContent = "This link isn't complete";
  lead.textContent = "The code in it should have 8 letters and numbers. Ask your friend to send the link again.";
}

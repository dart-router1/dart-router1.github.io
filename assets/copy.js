for (const button of document.querySelectorAll('.copy')) {
  button.addEventListener('click', async () => {
    const command = button.nextElementSibling;
    try {
      await navigator.clipboard.writeText(command.textContent.trimEnd());
      button.textContent = 'Copied';
      document.querySelector('#copy-status').textContent = 'Command copied.';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(command);
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = 'Text selected';
      document.querySelector('#copy-status').textContent = 'Use your system copy shortcut.';
    }
  });
}

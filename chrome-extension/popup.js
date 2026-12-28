document.querySelectorAll('[data-url]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const url = el.getAttribute('data-url');
    if (url) {
      chrome.tabs.create({ url });
    }
  });
});

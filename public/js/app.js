// 1. Print button on the report page.
document.querySelectorAll('[data-print]').forEach(function (b) {
    b.addEventListener('click', function () { window.print(); });
});

// 2. Live search on the Find work page (asynchronous request with fetch).
// Without JavaScript the Search button still works as a normal form.
(function () {
    var form = document.querySelector('form[data-live]');
    var box = document.getElementById('results');
    var status = document.getElementById('live-status');
    if (!form || !box || !status || !window.fetch || !window.URLSearchParams) { return; }

    var timer = null;
    var controller = null;

    function update() {
        var query = new URLSearchParams(new FormData(form)).toString();
        var mine = new AbortController();
        if (controller) { controller.abort(); }
        controller = mine;

        box.setAttribute('aria-busy', 'true');
        status.textContent = 'Loading results...';

        fetch('/jobs?' + query + '&partial=1', { signal: mine.signal })
            .then(function (response) {
                if (!response.ok) { throw new Error('Bad response'); }
                return response.text();
            })
            .then(function (html) {
                box.innerHTML = html;
                status.textContent = 'Results updated.';
                var url = query ? '/jobs?' + query : '/jobs';
                history.replaceState(null, '', url);
                var back = document.querySelector('.view-switch input[name="back"]');
                if (back) { back.value = url; }
            })
            .catch(function (error) {
                if (error.name === 'AbortError') { return; }
                status.textContent = 'The results could not be updated. Press Search to try again.';
            })
            .finally(function () {
                if (mine === controller) { box.removeAttribute('aria-busy'); }
            });
    }

    form.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(update, 300);
    });
    form.addEventListener('submit', function (event) {
        event.preventDefault();
        clearTimeout(timer);
        update();
    });
})();

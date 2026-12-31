document.addEventListener("DOMContentLoaded", () => {
    const links = Array.from(document.querySelectorAll(".nav-item[data-target]"));

    function activate(link) {
        const target = link.dataset.target;
        for (const item of links) {
            item.classList.toggle("active", item === link);
            if (item === link) item.setAttribute("aria-current", "page");
            else item.removeAttribute("aria-current");
            document.getElementById(item.dataset.target).classList.toggle("active", item === link);
        }
        localStorage.setItem("activeTab", target);
        if (target === "selectCards") loadCards();
        if (target === "calc") {
            document.getElementById(target).dispatchEvent(new Event("preload"));
        }
    }

    for (const link of links) {
        link.addEventListener("click", event => {
            event.preventDefault();
            activate(link);
            window.scrollTo(0, 0);
        });
    }
    const saved = localStorage.getItem("activeTab");
    const target = saved === "prophecy" ? "calc" : saved;
    activate(links.find(item => item.dataset.target === target) || links[0]);

    for (const button of document.querySelectorAll(".open-dialog")) {
        const dialog = document.getElementById(button.getAttribute("aria-controls"));
        button.addEventListener("click", () => {
            dialog.showModal();
            dialog.querySelector(".guide-body").scrollTop = 0;
        });
        dialog.addEventListener("click", event => {
            if (event.target === dialog) dialog.close();
        });
    }

    // The link in the translated text is replaced on language changes.
    document.getElementById("topPage").addEventListener("click", event => {
        if (!event.target.closest('a[href="#algorithm"]')) return;
        event.preventDefault();
        const algorithm = document.getElementById("algorithm");
        algorithm.open = true;
        algorithm.querySelector("summary").focus({preventScroll: true});
        algorithm.scrollIntoView();
    });
});

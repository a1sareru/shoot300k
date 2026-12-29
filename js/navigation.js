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
        if (target === "calc" || target === "prophecy") {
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
    activate(links.find(item => item.dataset.target === localStorage.getItem("activeTab")) || links[0]);
});

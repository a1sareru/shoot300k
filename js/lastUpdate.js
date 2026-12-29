const year = new Date().getFullYear();
if (year > 2025) document.getElementById("copyright-end").textContent = "-" + year;

async function readDate(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path);
    const date = (await response.text()).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(path);
    return date;
}

const updateDates = new Map();
document.addEventListener("languagechange", () => {
    for (const source of ["repo", "data"]) {
        const id = source + "-last-updated";
        if (!document.getElementById(id)) continue;
        if (!updateDates.has(source)) updateDates.set(source, readDate(source + "-last-update").catch(() => null));
        updateDates.get(source).then(date => {
            const el = document.getElementById(id);
            if (!el) return;
            const days = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86400000));
            const error = source === "repo" ? "info.repo-last-failure" : "info.data-last-fail";
            el.textContent = getI18n(date ? "info." + id : error, {date, days});
        });
    }
});

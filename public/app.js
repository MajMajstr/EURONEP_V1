// 📱 Mobile menu toggle
const menu = document.querySelector('#mobile-menu');
const menuLinks = document.querySelector('.navbar__menu');
if (menu && menuLinks) {
  menu.addEventListener('click', () => {
    menu.classList.toggle('is-active');
    menuLinks.classList.toggle('active');
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const path = window.location.pathname;
  const container = document.getElementById("ponudba");
  if (!container) return;

  fetch("data/nepremicnine.json")
    .then(res => res.json())
    .then(data => {
      let objavaType = null;
      if (path.includes("prodamo.html")) objavaType = "prodamo";
      else if (path.includes("oddamo.html")) objavaType = "oddamo";
      else if (path.includes("kupimo.html")) objavaType = "kupimo";
      else if (path.includes("najamemo.html")) objavaType = "najamemo";

      let currentRegija = "all";
      let currentTip = "all";

      // 🏠 INDEX - prikaz 4 nepremičnin iz "prodamo"
      if (!objavaType && (path.endsWith("index.html") || path === "/" || path.includes("EURONEP"))) {
        const prodamo = data.filter(n => n.objava === "prodamo");
        prodamo.forEach(n => {
          const div = document.createElement("div");
          div.className = `nepremicnina show`;
          div.innerHTML = `
            <a href="oglas.html?id=${n.id}" class="naslov">${n.naslov}</a>
            <h3>${n.cena}€</h3>
            <a href="oglas.html?id=${n.id}">
              <img src="${n.slikeBase}/1.jpg" onerror="this.src='${n.slikeBase}/1.png'" alt="${n.naslov}" class="naslovna__slika">
            </a>
            <p class="kratek__opis">
              Posredovanje: Prodaja<br>
              
              Cena: ${n.cena}€
            </p>`;
          container.appendChild(div);
        });
        return;
      }

      // 🌐 Filtriranje za posamezne strani
      function renderFiltered() {
        container.innerHTML = "";
        const filtered = data.filter(n =>
          n.objava === objavaType &&
          (currentRegija === "all" || n.regija?.toLowerCase() === currentRegija) &&
          (currentTip === "all" || n.tip?.toLowerCase() === currentTip)
        );

        filtered.forEach(n => {
          const div = document.createElement("div");
          div.className = `nepremicnina show ${n.regija?.toLowerCase()} ${n.tip?.toLowerCase()}`;
          div.innerHTML = `
            <a href="oglas.html?id=${n.id}">${n.naslov}</a>
            <h3>${n.cena}€</h3>
            <a href="oglas.html?id=${n.id}">
              <img src="${n.slikeBase}/1.jpg" onerror="this.src='${n.slikeBase}/1.png'" alt="${n.naslov}">
            </a>
            <p class="kratek__opis">
              Posredovanje: ${n.objava.charAt(0).toUpperCase() + n.objava.slice(1)}<br>
              Cena: ${n.cena}€
            </p>`;
          container.appendChild(div);
        });
      }

      renderFiltered();

      // 🎯 Regija gumbi
      const regijaButtons = document.querySelectorAll("#myBtnContainer .btn");
      regijaButtons.forEach(btn => {
        btn.addEventListener("click", () => {
          const text = btn.textContent.trim().toLowerCase();
          currentRegija = (text === "izberi vse") ? "all" : text;
          renderFiltered();
        });
      });

      // 🏘️ Tip gumbi
      const tipButtons = document.querySelectorAll(".myButtonContainer1 .btn1");
      tipButtons.forEach(btn => {
        btn.addEventListener("click", () => {
          const text = btn.textContent.trim().toLowerCase();
          currentTip = (text === "izberi vse") ? "all" : text;
          renderFiltered();
        });
      });
    })
    .catch(err => {
      console.error("Napaka pri nalaganju nepremičnin:", err);
    });
});

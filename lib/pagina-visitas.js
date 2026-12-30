export function paginaVisitas({ total, hoy, esta }) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>JuviaBot-MD · Visitas</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(circle at 50% 0%, #3a0d14 0%, #14060a 55%, #0a0507 100%);
    color: #ffe9ee; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; padding: 24px;
  }
  main { width: 100%; max-width: 460px; text-align: center; }
  h1 { margin: 0; font-size: 30px; letter-spacing: 1px; color: #ff4f6d; text-shadow: 0 0 18px rgba(255,79,109,.45); }
  .sub { margin: 6px 0 22px; font-size: 13px; color: #c98f9c; letter-spacing: 2px; text-transform: uppercase; }
  .card {
    border: 1px solid rgba(255,79,109,.35); border-radius: 18px; padding: 26px 22px;
    background: linear-gradient(180deg, rgba(255,79,109,.10), rgba(255,79,109,.02));
    box-shadow: 0 18px 50px rgba(0,0,0,.55);
  }
  .card h2 { margin: 0 0 10px; font-size: 15px; font-weight: 600; color: #ffc3cf; letter-spacing: 1px; text-transform: uppercase; }
  .num { font-size: 64px; font-weight: 800; line-height: 1; color: #fff; text-shadow: 0 0 26px rgba(255,79,109,.6); }
  .detalle { margin: 14px 0 0; font-size: 14px; color: #e3b7c0; }
  .detalle b { color: #fff; }
  .pie { margin-top: 18px; font-size: 12px; color: #9c7580; }
  .punto { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #46d17a; margin-right: 6px; box-shadow: 0 0 10px #46d17a; }
</style>
</head>
<body>
  <main>
    <h1>JuviaBot-MD</h1>
    <p class="sub">Página del bot</p>
    <section class="card">
      <h2>Personas que entraron</h2>
      <div class="num" id="total">${total}</div>
      <p class="detalle">Hoy: <b id="hoy">${hoy}</b> · Esta visita fue la número <b>${esta}</b></p>
    </section>
    <p class="pie"><span class="punto"></span>La página sigue sumando cada ingreso</p>
  </main>
  <script>
    async function refrescar() {
      try {
        const respuesta = await fetch("/api/visitas?ver=1", { cache: "no-store" });
        const datos = await respuesta.json();
        document.getElementById("total").textContent = datos.total;
        document.getElementById("hoy").textContent = datos.hoy;
      } catch {}
    }
    refrescar();
    setInterval(refrescar, 8000);
  </script>
</body>
</html>`
}

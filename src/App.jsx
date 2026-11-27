import { useState } from "react";
import { CHURCHES } from "./data/churches";
import ChurchGlobe from "./ui/ChurchGlobe";
import ChurchChat from "./pages/ChurchChat";

function ChurchMap() {
  const [activeChurch, setActiveChurch] = useState(0);

  return (
    <main className="map-page" id="top">
      <div className="ambient-grid" aria-hidden="true" />

      <header className="site-header">
        <a className="brand" href="#top" aria-label="didymus.ai home">
          didymus<span>.</span>ai
        </a>
        <a className="map-chat-link" href="/rak-evangelical/chat">
          Demo Chat: RAK Evangelical Church <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="map-hero" aria-label="Church map">
        <ChurchGlobe
          activeIndex={activeChurch}
          onActiveChange={setActiveChurch}
        />

        <div className="hero-copy">
          <h1>
            <em>Explore</em> <br />
            churches <br />
            worldwide
          </h1>
          <p>
            didymus.ai is a beta project that listens to a church's sermons to
            decipher their beliefs and map them so you can explore churches
            around the world.
          </p>
        </div>

        <section className="location-rail" aria-label="Churches on the map">
          <div className="rail-heading">
            <span>Churches on the map</span>
            <span>{String(CHURCHES.length).padStart(2, "0")} locations</span>
          </div>
          <div className="location-list">
            {CHURCHES.map((church, index) => (
              <button
                className={`location-card ${activeChurch === index ? "is-active" : ""}`}
                key={church.id}
                onClick={() => setActiveChurch(index)}
                type="button"
              >
                <span className="location-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="location-copy">
                  <strong>{church.shortName}</strong>
                  <span>
                    {church.city} · {church.countryCode}
                  </span>
                </span>
                <span className="location-arrow" aria-hidden="true">
                  ↗
                </span>
              </button>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}

function App() {
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  const church = CHURCHES.find((item) => item.id === "rak-evangelical");

  if (pathname === `/${church.id}/chat`) return <ChurchChat church={church} />;
  if (pathname === "/") return <ChurchMap />;

  return (
    <main className="chat-page">
      <header className="site-header chat-header">
        <a className="brand" href="/" aria-label="didymus.ai home">
          didymus<span>.</span>ai
        </a>
      </header>
      <div className="chat-content chat-not-found">
        <section className="chat-intro">
          <h1>Page not found.</h1>
          <p>
            This page isn’t available. You can return to the map or try the demo
            chat.
          </p>
        </section>
        <a href="/">Back to map</a>
        {" · "}
        <a href="/rak-evangelical/chat">Demo Chat: RAK Evangelical Church</a>
      </div>
    </main>
  );
}

export default App;

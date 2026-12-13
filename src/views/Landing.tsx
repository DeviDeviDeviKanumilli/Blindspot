import Brand from "../components/Brand";
import { useRef, useState } from "react";
import { Map, X } from "lucide-react";
export default function Landing() {
  const [open, toggle] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <main
      className="landing"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          toggle(false);
          trigger.current?.focus();
        }
      }}
    >
      <div
        className="landNav"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
        }}
      >
        <Brand />
        <button
          ref={trigger}
          aria-expanded={open}
          aria-controls="surveys"
          onClick={() => toggle(!open)}
        >
          Survey data {open ? <X size={17} /> : <Map size={17} />}
        </button>
        <div id="surveys" hidden={!open}>
          <a href="#overview">
            Araihazar, Bangladesh <span>Well survey, 2000–01</span>
          </a>
          <a href="#map/us">
            California, United States{" "}
            <span>USGS monitoring wells, 2022–23</span>
          </a>
          <a href="#replay/india">
            India <span>Monsoon readings, 2024</span>
          </a>
        </div>
      </div>
      <div className="landIntro">
        <h1>
          Which wells
          <br />
          need retesting?
        </h1>
        <p>
          Map arsenic readings, compare nearby wells and plan where your field
          team should test next.
        </p>
        <a href="#overview">Open dashboard</a>
      </div>
      <img
        className="cutaway"
        src="/well.svg"
        alt="A hand pump draws water from a layer of water-bearing sand."
      />
    </main>
  );
}

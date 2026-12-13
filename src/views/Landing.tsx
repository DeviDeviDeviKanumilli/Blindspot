import AquiferMark from "../components/AquiferMark";
import { useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Globe2, Menu, X } from "lucide-react";
import { MAP_DATASETS } from "../data/registry";
import "../landing.css";

const features = [
  ["Bangladesh", "bd-araihazar"],
  ["United States", "us-usgs-wqp"],
  ["Cambodia", "kh-wellmap-2010"],
];

export default function Landing() {
  const panel = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState("Menu");
  function open(title: string) {
    setSection(title);
    if (!panel.current?.open) panel.current?.showModal();
    panel.current?.querySelector("button")?.focus();
    panel.current?.scrollTo(0, 0);
  }
  const links = (
    <>
      <button onClick={() => open("How it works")}>How it works</button>
      <button onClick={() => open("Datasets")}>Datasets</button>
    </>
  );

  return (
    <main className="riverHome">
      <div className="riverTop">
        <div className="riverBrand">
          <AquiferMark lines="#222222" />
          Aquifer
        </div>
        <div className="riverLinks">{links}</div>
        <a className="riverLaunch" href="#replay/overview">
          Open dashboard <ArrowUpRight size={17} />
        </a>
        <button
          className="riverMenu"
          aria-label="Open menu"
          onClick={() => open("Menu")}
        >
          <Menu />
        </button>
      </div>
      <div className="riverIntro">
        <h1>
          Groundwater,
          <br />
          <em>in focus.</em>
        </h1>
        <p>
          Explore arsenic levels in wells, compare nearby readings, and plan
          where to test next.
        </p>
        <a className="riverExplore" href="#map">
          Explore map <ArrowRight size={21} />
        </a>
      </div>
      <div className="riverFoot">
        <span>
          <Globe2 size={17} /> Featured datasets
        </span>
        <div>
          {features.map(([label, id]) => (
            <a href={"#map/" + id} key={id}>
              {label}
              <ArrowUpRight size={15} />
            </a>
          ))}
        </div>
      </div>
      <dialog
        ref={panel}
        aria-labelledby="riverTitle"
        onClick={(e) => {
          if (e.target === e.currentTarget) panel.current?.close();
        }}
      >
        <div className="riverPanel">
          <div className="riverHeading">
            <h2 id="riverTitle">{section}</h2>
            <button aria-label="Close" onClick={() => panel.current?.close()}>
              <X />
            </button>
          </div>
          {section === "Menu" ? (
            links
          ) : section === "Datasets" ? (
            MAP_DATASETS.map((d) => (
              <a key={d.id} href={"#map/" + d.id}>
                <span>
                  {d.shortName}
                  <small>
                    {d.categoryLabel} · {d.recordCount.toLocaleString("en-US")}{" "}
                    records
                  </small>
                </span>
                <ArrowUpRight size={18} />
              </a>
            ))
          ) : (
            <>
              <p>
                Aquifer helps field teams decide which wells to revisit.
                Historical readings alone cannot establish current water safety.
              </p>
              <a href="#map">
                <span>
                  Explore the map
                  <small>
                    Choose a survey, zoom into a group and select a well to
                    inspect its measurements.
                  </small>
                </span>
                <ArrowRight />
              </a>
              <a href="#ingest">
                <span>
                  Import field results
                  <small>
                    Add your own readings and keep them on this device.
                  </small>
                </span>
                <ArrowRight />
              </a>
              <a href="#map/bd-araihazar">
                <span>
                  Plan inspections
                  <small>
                    Choose Plan inspections on the survey map to compare
                    candidate sites within your testing budget.
                  </small>
                </span>
                <ArrowRight />
              </a>
              <a href="#cards">
                <span>
                  Prepare field cards
                  <small>Take selected records into the field.</small>
                </span>
                <ArrowRight />
              </a>
            </>
          )}
        </div>
      </dialog>
    </main>
  );
}

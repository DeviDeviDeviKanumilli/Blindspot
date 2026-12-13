import { lazy, Suspense } from "react";
import AquiferMark from "../components/AquiferMark";
import { useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Globe2, Menu, X } from "lucide-react";
import { MAP_DATASETS } from "../data/registry";
import "../landing.css";

const Preview = lazy(() => import("./Globe"));
const features = [
  ["Bangladesh", "bd-araihazar"],
  ["United States", "us-usgs-wqp"],
  ["Cambodia", "kh-wellmap-2010"],
];

export default function Landing() {
  const [country, region] = useState("");
  const [minimum, min] = useState(0);
  const [term, query] = useState("");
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
      <button onClick={() => open("Interactive preview")}>Preview</button>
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
          Overview <ArrowUpRight size={17} />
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
          Prioritize wells
          <br />
          <em>for retesting.</em>
        </h1>
        <p>
          Explore arsenic levels in wells, compare nearby readings, and plan
          where to test next.
        </p>
        <a className="riverExplore" href="#map">
          Explore wells <ArrowRight size={21} />
        </a>
        <a className="demoLink" href="#replay/queue-demo">
          Try the fictional scenario →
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
          {section === "Interactive preview" ? (
            <Suspense fallback="Loading globe…">
              <Preview />
            </Suspense>
          ) : section === "Menu" ? (
            links
          ) : section === "Datasets" ? (
            <>
              <input
                aria-label="Filter datasets"
                placeholder="Country, method, year, source or count"
                value={term}
                onChange={(e) => query(e.target.value)}
              />
              <div className="catalogFilters">
                <select
                  aria-label="Geography"
                  value={country}
                  onChange={(e) => region(e.target.value)}
                >
                  <option value="">All regions</option>
                  {[...new Set(MAP_DATASETS.map((d) => d.country))]
                    .sort()
                    .map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                </select>
                <select
                  aria-label="Record count"
                  value={minimum}
                  onChange={(e) => min(+e.target.value)}
                >
                  {[0, 100, 1000, 10000].map((n) => (
                    <option key={n} value={n}>
                      {n ? n.toLocaleString() + "+ records" : "Any size"}
                    </option>
                  ))}
                </select>
              </div>
              {MAP_DATASETS.filter(
                (d) =>
                  (!country || country === d.country) &&
                  d.recordCount >= minimum,
              )
                .filter((d) =>
                  [
                    d.shortName,
                    d.country,
                    d.method,
                    d.citation,
                    d.collectionDatePrecision,
                    d.recordCount,
                  ]
                    .join(" ")
                    .toLowerCase()
                    .includes(term.toLowerCase()),
                )
                .map((d) => (
                  <a key={d.id} href={"#map/" + d.id}>
                    <span>
                      {d.shortName}
                      <small>
                        {d.categoryLabel} · {d.collectionDatePrecision} ·{" "}
                        {d.recordCount.toLocaleString("en-US")} records
                      </small>
                    </span>
                    <ArrowUpRight size={18} />
                  </a>
                ))}
            </>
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
              <a href="#map/bd-araihazar/plan">
                <span>
                  Plan inspections
                  <small>
                    Compare candidate sites within your testing budget.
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

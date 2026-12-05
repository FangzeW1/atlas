import { Discovery } from "./discovery";

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to discovery</a>
      <header className="site-header">
        <div className="shell brand">
          <span className="brand-mark" aria-hidden="true">A</span>
          ATLAS
        </div>
      </header>
      <main id="main" className="shell" tabIndex={-1}>
        <div className="intro">
          <h1>Discover opportunities</h1>
          <p>Explore employer job boards for your next step in IT.</p>
        </div>
        <Discovery />
      </main>
    </>
  );
}

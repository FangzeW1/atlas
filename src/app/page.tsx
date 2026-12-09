import { AccountLink } from "./account/account-link";
import { Discovery } from "./discovery";

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to discovery</a>
      <header className="site-header">
        <div className="shell discovery-shell site-nav">
          <div className="brand"><span className="brand-mark" aria-hidden="true">A</span>ATLAS</div>
          <AccountLink />
        </div>
      </header>
      <main id="main" className="shell discovery-shell" tabIndex={-1}>
        <div className="intro">
          <h1>Discover where your skills belong.</h1>
          <p>Explore career opportunities across industries, discover employers directly, and understand how their work aligns with your skills and interests.</p>
        </div>
        <Discovery />
      </main>
    </>
  );
}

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
          <h1>Discover beyond the obvious.</h1>
          <p>Explore overlooked career opportunities directly from employers, verify application details, and discover how each role aligns with your career goals.</p>
        </div>
        <Discovery />
      </main>
    </>
  );
}

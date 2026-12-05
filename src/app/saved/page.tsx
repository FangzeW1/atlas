import Link from "next/link";
import { AccountLink } from "../account/account-link";
import { SavedList } from "./saved-list";

export const metadata = { title: "Saved opportunities | ATLAS" };

export default function SavedPage() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to saved opportunities</a>
      <header className="site-header">
        <div className="shell site-nav">
          <div className="brand"><Link href="/">ATLAS</Link></div>
          <AccountLink />
        </div>
      </header>
      <main id="main" className="shell saved-page" tabIndex={-1}>
        <div className="intro">
          <h1>Saved opportunities</h1>
          <p>These listings show the details available when you saved them. Current availability is unknown.</p>
        </div>
        <SavedList />
      </main>
    </>
  );
}

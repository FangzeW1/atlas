import Link from "next/link";
import { AccountLink } from "./account-link";
import { AccountControls } from "./account-controls";

export const metadata = { title: "Account | ATLAS" };

export default function AccountPage() {
  return (
    <>
      <header className="site-header">
        <div className="shell site-nav">
          <div className="brand"><Link href="/">ATLAS</Link></div>
          <AccountLink />
        </div>
      </header>
      <main className="shell account-page">
        <div className="intro"><h1>Account</h1></div>
        <AccountControls />
      </main>
    </>
  );
}

import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap space-y-6 py-20 lg:py-28">
      <h1 className="title-lg">There is nothing at this address</h1>
      <p className="lead">The link may be old, or missing a letter.</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/explore" className="btn btn-ink">
          See the menu
        </Link>
        <Link href="/" className="btn btn-line">
          Go home
        </Link>
      </div>
    </div>
  );
}

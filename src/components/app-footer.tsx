import Link from "next/link";

export function AppFooter() {
  return (
    <footer className="border-t border-token px-6 py-6 text-center text-xs leading-5 text-muted">
      <p>pixzer · Early access foundation · No games or firmware included</p>
      <nav aria-label="Legal" className="mt-2 flex justify-center gap-4">
        <Link className="quiet-link underline underline-offset-4" href="/privacy">
          Privacy
        </Link>
        <Link className="quiet-link underline underline-offset-4" href="/terms">
          Terms
        </Link>
      </nav>
      <p className="mx-auto mt-2 max-w-2xl">
        Nintendo and the console names shown are trademarks of their respective
        owners. pixzer is an independent project and is not affiliated with,
        endorsed by, or sponsored by Nintendo.
      </p>
    </footer>
  );
}

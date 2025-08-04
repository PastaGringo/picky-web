export default function Home() {
  return (
    <main className="min-h-screen text-gray-100">
      <div className="dashboard-container mx-auto py-16 md:py-20">
        <header className="mb-12">
          <h1 className="text-4xl md:text-5xl font-semibold tracking-tight">
            Picky
          </h1>
          <p className="mt-4 text-gray-300 max-w-2xl">
            Picky is a decentralized personal photo gallery powered by Pubky.
            Your images are stored in your own space <code className="px-1.5 py-0.5 rounded bg-gray-800/80">/pub/picky-app</code>
            and shared via a public link. No proprietary server dependency.
          </p>
        </header>

        <section className="grid gap-8 md:grid-cols-2 items-start">
          <div className="space-y-6">
            <ul className="space-y-3 text-gray-300">
              <li className="flex items-start gap-3"><span className="mt-1 h-2 w-2 rounded-full bg-emerald-500"></span> Direct Pubky storage, fully under your control.</li>
              <li className="flex items-start gap-3"><span className="mt-1 h-2 w-2 rounded-full bg-emerald-500"></span> Public gallery accessible by key.</li>
              <li className="flex items-start gap-3"><span className="mt-1 h-2 w-2 rounded-full bg-emerald-500"></span> No account creation, authenticate via Pubky Ring.</li>
            </ul>

            <a
              href="/login"
              className="group inline-flex items-center gap-4 rounded-xl border border-gray-800 bg-gray-900 hover:bg-gray-850 px-5 py-4 transition-colors"
            >
              <img
                src="https://pubky.app/_next/image?url=%2Fimages%2Fwebp%2Fpubky-ring.webp&w=384&q=75"
                alt="Pubky Ring"
                className="h-10 w-10 rounded-md object-contain ring-1 ring-gray-800"
              />
              <div>
                <div className="font-medium">Login with Pubky Ring</div>
                <div className="text-sm text-gray-400 group-hover:text-gray-300">Scan a QR code to log in</div>
              </div>
            </a>
          </div>

          <div className="relative rounded-2xl border border-gray-800 bg-gradient-to-b from-gray-900 to-gray-950 p-6 md:p-8">
            <div className="space-y-3">
              <div className="text-sm uppercase tracking-wider text-gray-400">How it works</div>
              <ol className="space-y-2 text-gray-300 list-decimal list-inside">
                <li>Sign in with Pubky Ring</li>
                <li>Upload your images into your Pubky space</li>
                <li>Share your public gallery via a link</li>
              </ol>
            </div>
          </div>
        </section>

        <footer className="mt-12 md:mt-16 text-sm text-gray-500">
          Built with ❤️ and Pubky. This project uses only client-side <code className="px-1.5 py-0.5 rounded bg-gray-800/80">pubky://</code> APIs.
        </footer>
      </div>
    </main>
  );
}

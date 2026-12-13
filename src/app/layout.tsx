import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoxCut — Studio Match-Cut Documentaire",
  description:
    "Générez automatiquement des montages vidéo match-cut d'articles de presse avec Playwright et Remotion.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark">
      <body className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-[#FFE838]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}

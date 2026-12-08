import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Big_Shoulders } from "next/font/google";
import "@conquista/ui/styles.css";
import "./styles.css";

const display = Big_Shoulders({ subsets: ["latin"], variable: "--font-display", axes: ["opsz"] });
const ui = Barlow_Condensed({ subsets: ["latin"], variable: "--font-ui", weight: ["500", "600", "700", "800"] });
const body = Barlow({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Conquista",
  description: "Estratégia territorial online para até oito comandantes.",
};

export const viewport: Viewport = { themeColor: "#06080b", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${display.variable} ${ui.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}

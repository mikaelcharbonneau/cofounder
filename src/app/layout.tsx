import type { Metadata } from "next";
import "./globals.css";
import { CofounderProvider } from "../lib/store";
import { ThemeProvider } from "../lib/theme";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  title: "Cofounder — Start autonomous companies",
  description: "Cofounder runs your entire company with AI — Mail, Messages, Contacts, Tasks, Ads, Social, Wallet, Domains, Analytics & Files.",
  icons: {
    icon: "/brand/sunflower-color.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased selection:bg-[#dcecff] selection:text-[#173e66]">
        <ThemeProvider>
          <CofounderProvider>
            {children}
            <Toaster position="bottom-right" richColors />
          </CofounderProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

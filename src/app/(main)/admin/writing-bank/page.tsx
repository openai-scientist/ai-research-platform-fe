import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { WritingBankScreen } from "./_components/writing-bank-screen";

export const metadata: Metadata = {
  title: `Writing Bank · ${APP_CONFIG.name}`,
  description: "Choose which Writing Bank journals and research contexts the writing stage offers users.",
};

export default function Page() {
  return <WritingBankScreen />;
}

import type { Metadata } from "next"
import { AboutDeveloper } from "@/components/about-developer"

export const metadata: Metadata = {
  title: "About the Developer | BLACK DIAMOND",
  description: "Meet Himanshu Goswami, the creator behind BLACK DIAMOND.",
}

export default function AboutPage() {
  return <AboutDeveloper />
}

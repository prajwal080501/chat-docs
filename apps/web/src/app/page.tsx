import { redirect } from "next/navigation";

// Unauthenticated visitors never reach this page: src/proxy.ts redirects them to /login.
export default function Home() {
  redirect("/dashboard");
}

import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth-forms";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function MasukPage() {
  if (await currentUser()) redirect("/dashboard");
  return <LoginForm />;
}

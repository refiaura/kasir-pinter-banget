import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/auth-forms";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function DaftarPage() {
  if (await currentUser()) redirect("/dashboard");
  return <RegisterForm />;
}

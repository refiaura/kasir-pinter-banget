import { currentUser, jsonError } from "@/lib/http";

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Silakan masuk terlebih dahulu." }, { status: 401 });
    return Response.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}

import { getServerSession } from "next-auth";

export async function getServerAuthHeaders(): Promise<Record<string, string>> {
  const session = await getServerSession();
  const headers: Record<string, string> = {};

  if (session?.user?.access_token) {
    headers.Authorization = `Bearer ${session.user.access_token}`;
  }

  return headers;
}

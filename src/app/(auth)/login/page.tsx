import { AuthForm } from "../AuthForm";
import { signIn } from "../actions";
import { safeNextPath } from "@/lib/safe-next";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  return <AuthForm mode="signIn" action={signIn} next={safeNextPath(next, "/portal")} />;
}

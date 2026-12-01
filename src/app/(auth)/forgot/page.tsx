import { ForgotForm } from "../PasswordForms";
import { requestPasswordReset } from "../actions";

export default async function ForgotPage({ searchParams }: PageProps<"/forgot">) {
  const { expired } = await searchParams;
  return <ForgotForm action={requestPasswordReset} expired={expired === "1"} />;
}

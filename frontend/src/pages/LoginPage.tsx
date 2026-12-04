import { Navigate } from "react-router-dom";
import { useAppData } from "@/app/providers/DataProvider";
import { LoginForm } from "@/features/auth/LoginForm";
import { Toast } from "@/widgets/app-shell/Toast";

export function LoginPage() {
  const { user, authPresets, loginWithCredentials, loginAsPreset, toastMessage } =
    useAppData();

  if (user) {
    return <Navigate to="/home" replace />;
  }

  return (
    <div className="login-page">
      <LoginForm
        presets={authPresets}
        onLoginCredentials={loginWithCredentials}
        onLoginPreset={loginAsPreset}
      />
      <Toast message={toastMessage} />
    </div>
  );
}

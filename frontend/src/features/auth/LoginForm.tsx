import { useState, type FormEvent } from "react";
import type { AuthUser } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";

interface LoginFormProps {
  presets: AuthUser[];
  onLoginCredentials: (email: string, password: string) => void;
  onLoginPreset: (userId: string) => void;
}

export function LoginForm({
  presets,
  onLoginCredentials,
  onLoginPreset,
}: LoginFormProps) {
  const [email, setEmail] = useState(presets[0]?.email ?? "");
  const [password, setPassword] = useState("demo-restovision");
  const [error, setError] = useState("");

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError("Укажите электронную почту и пароль.");
      return;
    }
    setError("");
    onLoginCredentials(email, password);
  }

  return (
    <div className="login-card">
      <div className="login-brand">
        <Icon name="mark" className="brand-mark" />
        <div>
          <strong>Restovision</strong>
          <small>Операционная видеоаналитика ресторана</small>
        </div>
      </div>

      <div className="login-head">
        <span className="badge yellow">Демонстрационная среда</span>
        <h1>Вход в платформу</h1>
        <p className="muted small">
          Авторизация работает на моковых данных и сохраняется в этом браузере.
        </p>
      </div>

      <form className="stack" onSubmit={handleSubmit}>
        <label className="field">
          Электронная почта
          <input
            className="control"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@restovision.demo"
            required
          />
        </label>
        <label className="field">
          Пароль
          <input
            className="control"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
          />
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <button className="btn primary" type="submit">
          Войти в систему
        </button>
      </form>

      <div className="login-presets">
        <span className="small muted">Быстрый вход по роли</span>
        <div className="stack">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-btn"
              onClick={() => onLoginPreset(preset.id)}
            >
              <span className="avatar">{preset.initials}</span>
              <span>
                <strong>{preset.name}</strong>
                <small>{preset.roleTitle}</small>
              </span>
              <Icon name="chevron" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

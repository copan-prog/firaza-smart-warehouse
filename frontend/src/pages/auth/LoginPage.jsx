import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { DEFAULT_REDIRECT_PATH, getSafeRedirectPath } from '../../services/authService';

export default function LoginPage() {
  const { isAuthenticated, isInitializing, login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fromLocation = location.state?.from;
  const requestedRedirect = fromLocation
    ? `${fromLocation.pathname ?? ''}${fromLocation.search ?? ''}`
    : DEFAULT_REDIRECT_PATH;
  const safeRedirectPath = getSafeRedirectPath(requestedRedirect);

  useEffect(() => {
    document.title = 'Masuk - Firaza';
  }, []);

  if (!isInitializing && isAuthenticated) {
    return <Navigate to={safeRedirectPath} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      await login({ email, password, rememberMe });
      navigate(safeRedirectPath, { replace: true });
    } catch (error) {
      setErrorMessage(error.message || 'Username atau password Salah.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordClick = () => {
    showToast('Fitur Lupa Kata Sandi & OTP Email akan tersedia pada tahap M4.', 'info');
  };

  return (
    <div>
      <h1 className="text-center text-[20px] leading-[1.35] font-semibold text-[#182A2A] sm:text-[24px]">
        Selamat Datang
      </h1>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3.5 sm:mt-5 sm:space-y-4">
        <div className="flex flex-col gap-1 sm:gap-1.5">
          <label
            htmlFor="login-email"
            className="text-[11px] leading-[1.45] font-semibold text-[#182A2A] sm:text-[11.5px]"
          >
            Email
          </label>
          <input
            id="login-email"
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (errorMessage) setErrorMessage('');
            }}
            placeholder="nama@gmail.com"
            className="h-[36px] w-full rounded-[6px] border border-[#C7D4CE] bg-white px-3 text-[12px] leading-[1.45] text-[#182A2A] transition-colors placeholder:text-[#596F69] hover:border-[#83B6A7] focus:border-[#157A62] focus:outline-none focus:ring-1 focus:ring-[#157A62] sm:h-[40px] sm:text-[12.5px]"
          />
        </div>

        <div className="flex flex-col gap-1 sm:gap-1.5">
          <label
            htmlFor="login-password"
            className="text-[11px] leading-[1.45] font-semibold text-[#182A2A] sm:text-[11.5px]"
          >
            Kata Sandi
          </label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="••••••••"
              className="h-[36px] w-full rounded-[6px] border border-[#C7D4CE] bg-white pr-9 pl-3 text-[12px] leading-[1.45] text-[#182A2A] transition-colors placeholder:text-[#596F69] hover:border-[#83B6A7] focus:border-[#157A62] focus:outline-none focus:ring-1 focus:ring-[#157A62] sm:h-[40px] sm:pr-10 sm:text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
              className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#596F69] transition-colors hover:text-[#182A2A] focus:outline-none focus-visible:text-[#157A62] sm:w-10"
            >
              {showPassword ? <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <EyeOff className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
            </button>
          </div>
          {errorMessage ? (
            <div
              role="alert"
              className="text-[11px] leading-[1.45] font-medium text-red-500 sm:text-[11.5px]"
            >
              {errorMessage}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none sm:gap-2">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="size-3.5 cursor-pointer rounded-[3px] border border-[#A8BAB3] accent-[#157A62]"
            />
            <span className="text-[11px] leading-[1.45] font-normal text-[#596F69] sm:text-[11.5px]">
              Ingat saya
            </span>
          </label>

          <button
            type="button"
            onClick={handleForgotPasswordClick}
            className="cursor-pointer text-[11px] leading-[1.45] font-semibold text-[#157A62] transition-colors hover:text-[#116450] hover:underline focus:outline-none focus-visible:underline sm:text-[11.5px]"
          >
            Lupa kata sandi?
          </button>
        </div>

        <div className="pt-1.5 sm:pt-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-[38px] w-full cursor-pointer items-center justify-center rounded-[6px] bg-[#157A62] px-6 text-[12px] leading-[1.45] font-bold text-white transition-colors hover:bg-[#116450] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] disabled:cursor-not-allowed disabled:opacity-60 sm:h-[42px] sm:text-[12.5px]"
          >
            Masuk
          </button>
        </div>
      </form>
    </div>
  );
}


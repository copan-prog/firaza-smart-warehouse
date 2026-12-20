import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import {
  DEFAULT_REDIRECT_PATH,
  clearPendingPasswordReset,
  requestPasswordResetOtp,
} from '../../services/authService';

export default function ForgotPasswordPage() {
  const { isAuthenticated, isInitializing } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    document.title = 'Lupa Kata Sandi - Firaza';
  }, []);

  if (!isInitializing && isAuthenticated) {
    return <Navigate to={DEFAULT_REDIRECT_PATH} replace />;
  }

  const handleCancel = () => {
    clearPendingPasswordReset();
    navigate('/login');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const result = await requestPasswordResetOtp({ email });
      navigate('/verify-otp', { state: { email: result.email } });
    } catch (error) {
      setErrorMessage(error.message || 'Format email tidak valid.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <h1 className="text-center text-[20px] leading-[1.35] font-semibold text-[#182A2A] sm:text-[24px]">
        Lupa Kata Sandi?
      </h1>
      <p className="mt-1 text-center text-[11px] leading-[1.45] text-[#596F69] sm:text-[12.5px]">
        Silahkan masukkan Email akun Anda untuk menerima
        <br />
        kode OTP Anda.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-5 sm:mt-6 sm:space-y-6">
        <div className="flex flex-col gap-1 sm:gap-1.5">
          <label
            htmlFor="forgot-password-email"
            className="text-[11px] leading-[1.45] font-semibold text-[#182A2A] sm:text-[11.5px]"
          >
            Email
          </label>
          <input
            id="forgot-password-email"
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
          {errorMessage ? (
            <div
              role="alert"
              className="text-[11px] leading-[1.45] font-medium text-red-500 sm:text-[11.5px]"
            >
              {errorMessage}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-[1fr_1.09fr] gap-3 sm:gap-4">
          <button
            type="button"
            onClick={handleCancel}
            className="flex h-[38px] w-full cursor-pointer items-center justify-center rounded-[6px] border border-[#6C7B7B] bg-white px-4 text-[12px] leading-[1.45] font-bold text-[#344C47] transition-colors hover:bg-[#F5F9F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62] sm:h-[42px] sm:text-[12.5px]"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-[38px] w-full cursor-pointer items-center justify-center rounded-[6px] bg-[#157A62] px-4 text-[12px] leading-[1.45] font-bold text-white transition-colors hover:bg-[#116450] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] disabled:cursor-not-allowed disabled:opacity-60 sm:h-[42px] sm:text-[12.5px]"
          >
            Lanjut
          </button>
        </div>
      </form>
    </div>
  );
}


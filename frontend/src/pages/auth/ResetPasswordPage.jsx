import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import successCheckIcon from '../../assets/icons/success-check.svg';
import { useAuth } from '../../hooks/useAuth';
import {
  DEFAULT_REDIRECT_PATH,
  getPendingPasswordReset,
  resetPassword,
} from '../../services/authService';

export default function ResetPasswordPage() {
  const { isAuthenticated, isInitializing } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const pendingReset = getPendingPasswordReset();
  const targetEmail = location.state?.email || pendingReset?.email || '';
  const resetToken = location.state?.resetToken || pendingReset?.resetToken || '';

  useEffect(() => {
    document.title = isSuccess ? 'Sandi Berhasil Diubah - Firaza' : 'Kata Sandi Baru - Firaza';
  }, [isSuccess]);

  if (!isInitializing && isAuthenticated) {
    return <Navigate to={DEFAULT_REDIRECT_PATH} replace />;
  }

  if (!isSuccess && (!targetEmail || !resetToken)) {
    return <Navigate to="/forgot-password" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      await resetPassword({
        email: targetEmail,
        resetToken,
        newPassword,
        confirmPassword,
      });
      setIsSuccess(true);
    } catch (error) {
      setErrorMessage(error.message || 'Password yang dimasukkan tidak memenuhi syarat.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSuccess) {
    return (
      <div className="flex flex-col items-center py-1 text-center sm:py-2">
        <img
          src={successCheckIcon}
          alt=""
          className="block h-14 w-14 shrink-0 sm:h-16 sm:w-16"
        />

        <h1 className="mt-2 text-[18px] leading-[1.4] font-bold text-[#182A2A] sm:text-[20px]">
          Sandi Berhasil Diubah!
        </h1>

        <p className="-mx-2 mt-1 text-[11.5px] leading-[1.45] text-[#6C7B7B] sm:-mx-4 sm:text-[12.5px]">
          Sandi Anda telah berhasil diperbaharui{' '}
          <br className="hidden sm:inline" />
          Silahkan gunakan sandi baru untuk masuk ke akun Anda.
        </p>

        <button
          type="button"
          onClick={() => navigate('/login', { replace: true })}
          className="mt-5 flex h-[36px] w-[140px] cursor-pointer items-center justify-center rounded-[6px] bg-[#059669] px-4 text-[12px] leading-[1.45] font-semibold text-white transition-colors hover:bg-[#047857] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] sm:mt-6 sm:h-[40px] sm:w-[155px]"
        >
          Selesai
        </button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-center text-[20px] leading-[1.35] font-semibold text-[#182A2A] sm:text-[24px]">
        Kata Sandi Baru
      </h1>
      <p className="-mx-2 mt-1.5 text-center text-[11.5px] leading-[1.45] text-[#596F69] sm:mx-0 sm:mt-2 sm:text-[12.5px]">
        Buat kata sandi baru yang berbeda dari sebelumnya{' '}
        <br className="hidden sm:inline" />
        (minimal 8 karakter, kombinasi huruf dan angka).
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-3.5 sm:mt-6 sm:space-y-4">
        <div className="flex flex-col gap-1 sm:gap-1.5">
          <label
            htmlFor="reset-new-password"
            className="text-[11px] leading-[1.45] font-semibold text-[#182A2A] sm:text-[11.5px]"
          >
            Kata Sandi Baru
          </label>
          <div className="relative">
            <input
              id="reset-new-password"
              type={showNewPassword ? 'text' : 'password'}
              name="newPassword"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="Masukan kata sandi baru"
              className="h-[36px] w-full rounded-[6px] border border-[#C7D4CE] bg-white pr-9 pl-3 text-[12px] leading-[1.45] text-[#182A2A] transition-colors placeholder:text-[#596F69] hover:border-[#83B6A7] focus:border-[#157A62] focus:outline-none focus:ring-1 focus:ring-[#157A62] sm:h-[40px] sm:pr-10 sm:text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => setShowNewPassword((prev) => !prev)}
              aria-label={showNewPassword ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'}
              className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#596F69] transition-colors hover:text-[#182A2A] focus:outline-none focus-visible:text-[#157A62] sm:w-10"
            >
              {showNewPassword ? <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <EyeOff className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1 sm:gap-1.5">
          <label
            htmlFor="reset-confirm-password"
            className="text-[11px] leading-[1.45] font-semibold text-[#182A2A] sm:text-[11.5px]"
          >
            Konfirmasi Kata Sandi
          </label>
          <div className="relative">
            <input
              id="reset-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              name="confirmPassword"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="Ulangi kata sandi baru"
              className="h-[36px] w-full rounded-[6px] border border-[#C7D4CE] bg-white pr-9 pl-3 text-[12px] leading-[1.45] text-[#182A2A] transition-colors placeholder:text-[#596F69] hover:border-[#83B6A7] focus:border-[#157A62] focus:outline-none focus:ring-1 focus:ring-[#157A62] sm:h-[40px] sm:pr-10 sm:text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Tampilkan konfirmasi kata sandi'}
              className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#596F69] transition-colors hover:text-[#182A2A] focus:outline-none focus-visible:text-[#157A62] sm:w-10"
            >
              {showConfirmPassword ? <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <EyeOff className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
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

        <div className="pt-2 sm:pt-3">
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


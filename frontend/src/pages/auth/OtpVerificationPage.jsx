import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import {
  DEFAULT_REDIRECT_PATH,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SECONDS,
  getPendingPasswordReset,
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
} from '../../services/authService';

const EMPTY_OTP_DIGITS = Array.from({ length: OTP_LENGTH }, () => '');
const ONE_SECOND_MS = 1000;

export default function OtpVerificationPage() {
  const { isAuthenticated, isInitializing } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const inputRefs = useRef([]);

  const targetEmail = location.state?.email || getPendingPasswordReset()?.email || '';

  const [digits, setDigits] = useState(EMPTY_OTP_DIGITS);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(OTP_RESEND_COOLDOWN_SECONDS);

  useEffect(() => {
    document.title = 'Verifikasi Email - Firaza';
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, ONE_SECOND_MS);

    return () => window.clearInterval(timerId);
  }, [secondsLeft]);

  if (!isInitializing && isAuthenticated) {
    return <Navigate to={DEFAULT_REDIRECT_PATH} replace />;
  }

  if (!targetEmail) {
    return <Navigate to="/forgot-password" replace />;
  }

  const focusInput = (index) => {
    const targetInput = inputRefs.current[index];
    if (targetInput) {
      targetInput.focus();
      targetInput.select();
    }
  };

  const handleDigitChange = (index, rawValue) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (errorMessage) {
      setErrorMessage('');
    }

    if (!cleaned) {
      setDigits((prev) => prev.map((value, currentIndex) => (currentIndex === index ? '' : value)));
      return;
    }

    if (cleaned.length > 1) {
      const nextDigits = [...digits];
      for (let offset = 0; offset < cleaned.length && index + offset < OTP_LENGTH; offset += 1) {
        nextDigits[index + offset] = cleaned[offset];
      }
      setDigits(nextDigits);
      const nextFocusIndex = Math.min(index + cleaned.length - 1, OTP_LENGTH - 1);
      focusInput(nextFocusIndex);
      return;
    }

    setDigits((prev) =>
      prev.map((value, currentIndex) => (currentIndex === index ? cleaned : value)),
    );
    if (index < OTP_LENGTH - 1) {
      focusInput(index + 1);
    }
  };

  const handleKeyDown = (index, event) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      focusInput(index - 1);
      return;
    }

    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      focusInput(index - 1);
      return;
    }

    if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusInput(index + 1);
    }
  };

  const handlePaste = (event) => {
    event.preventDefault();
    const pastedDigits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pastedDigits) {
      return;
    }

    if (errorMessage) {
      setErrorMessage('');
    }

    const nextDigits = EMPTY_OTP_DIGITS.map((_, index) => pastedDigits[index] ?? '');
    setDigits(nextDigits);
    const lastFilledIndex = Math.min(pastedDigits.length - 1, OTP_LENGTH - 1);
    focusInput(lastFilledIndex);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const result = await verifyPasswordResetOtp({
        email: targetEmail,
        otp: digits.join(''),
      });
      navigate('/reset-password', {
        replace: true,
        state: { email: result.email, resetToken: result.resetToken },
      });
    } catch (error) {
      setErrorMessage(error.message || 'Kode OTP tidak ditemukan atau telah kedaluwarsa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (secondsLeft > 0 || isResending) {
      return;
    }

    setErrorMessage('');
    setIsResending(true);

    try {
      await requestPasswordResetOtp({ email: targetEmail });
      setDigits(EMPTY_OTP_DIGITS);
      setSecondsLeft(OTP_RESEND_COOLDOWN_SECONDS);
      focusInput(0);
    } catch (error) {
      setErrorMessage(error.message || 'Gagal mengirim ulang kode OTP.');
    } finally {
      setIsResending(false);
    }
  };

  const isResendDisabled = secondsLeft > 0 || isResending;

  return (
    <div>
      <h1 className="text-center text-[20px] leading-[1.35] font-semibold text-[#182A2A] sm:text-[24px]">
        Verifikasi Email
      </h1>
      <p className="mt-1.5 text-center text-[11.5px] leading-[1.45] text-[#596F69] sm:mt-2 sm:text-[12.5px]">
        Masukkan 6 digit kode verifikasi yang dikirim ke:
        <br />
        <span className="font-bold break-all text-[#596F69]">{targetEmail}</span>
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-5 sm:mt-6">
        <div
          className="flex items-center justify-between gap-1.5 sm:gap-2"
          onPaste={handlePaste}
        >
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(element) => {
                inputRefs.current[index] = element;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              maxLength={1}
              value={digit}
              onChange={(event) => handleDigitChange(index, event.target.value)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              aria-label={`Digit OTP ${index + 1}`}
              className={`size-[38px] rounded-[10px] border bg-white text-center text-[16px] font-semibold text-[#182A2A] shadow-[0px_0px_4px_0px_rgba(33,136,77,0.25)] transition-colors focus:ring-1 focus:outline-none sm:size-[46px] sm:text-[18px] ${
                errorMessage
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500'
                  : 'border-[#21884D]/35 hover:border-[#83B6A7] focus:border-[#157A62] focus:ring-[#157A62]'
              }`}
            />
          ))}
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-2.5 text-center text-[11px] leading-[1.45] font-medium text-red-500 sm:text-[11.5px]"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="mt-5 grid grid-cols-[1fr_1.09fr] gap-3 sm:mt-6 sm:gap-4">
          <button
            type="button"
            onClick={() => navigate('/forgot-password')}
            className="flex h-[38px] w-full cursor-pointer items-center justify-center rounded-[6px] border border-[#6C7B7B] bg-white px-4 text-[12px] leading-[1.45] font-bold text-[#344C47] transition-colors hover:bg-[#F5F9F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62] sm:h-[42px] sm:text-[12.5px]"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-[38px] w-full cursor-pointer items-center justify-center rounded-[6px] bg-[#157A62] px-4 text-[12px] leading-[1.45] font-bold text-white transition-colors hover:bg-[#116450] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] disabled:cursor-not-allowed disabled:opacity-60 sm:h-[42px] sm:text-[12.5px]"
          >
            Verifikasi
          </button>
        </div>
      </form>

      <div className="-mx-5 my-5 h-px bg-[#E2E9E6] sm:-mx-9 sm:my-6" />

      <p className="text-center text-[11.5px] leading-[1.45] text-[#182A2A] sm:text-[12.5px]">
        Tidak menerima kode?{' '}
        <button
          type="button"
          disabled={isResendDisabled}
          onClick={handleResend}
          className={
            isResendDisabled
              ? 'cursor-not-allowed font-bold text-[#9CA3AF]'
              : 'cursor-pointer font-bold text-[#0D5B49] transition-colors hover:text-[#157A62] hover:underline focus:outline-none focus-visible:underline'
          }
        >
          Kirim Ulang
        </button>
        {secondsLeft > 0 ? <span className="text-amber-500"> ({secondsLeft}s)</span> : null}
      </p>
    </div>
  );
}


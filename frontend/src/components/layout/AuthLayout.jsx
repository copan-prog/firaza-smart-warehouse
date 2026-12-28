import { Outlet } from 'react-router-dom';

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F5F9F7] p-4 sm:p-6">
      <div className="w-full max-w-[320px] rounded-[12px] border border-[#E2E9E6] bg-white px-5 py-6 shadow-[0px_0px_4px_2px_rgba(33,136,77,0.25)] sm:max-w-[400px] sm:px-9 sm:py-8">
        <Outlet />
      </div>
    </div>
  );
}


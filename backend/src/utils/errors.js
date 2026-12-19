export class ApiError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function mapPostgresError(error) {
  if (!error || !error.code) {
    return null;
  }

  switch (error.code) {
    case '23505':
      return new ApiError('Data duplikat terdeteksi dan melanggar aturan unik database.', 409);
    case '23503':
      return new ApiError('Data masih terhubung dengan relasi tabel lain.', 400);
    case '23514':
      return new ApiError('Data tidak memenuhi aturan validasi database.', 400);
    case '22P02':
      return new ApiError('Format parameter atau data tidak valid.', 400);
    case 'P0001':
      return new ApiError(error.message || 'Validasi aturan bisnis database gagal.', 400);
    default:
      return null;
  }
}

export function notFoundHandler(_req, res) {
  res.status(404).json({ message: 'Endpoint tidak ditemukan.' });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    res.status(err.status).json({ message: err.message });
    return;
  }

  const mapped = mapPostgresError(err);
  if (mapped) {
    res.status(mapped.status).json({ message: mapped.message });
    return;
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    res.status(400).json({ message: 'Format JSON request tidak valid.' });
    return;
  }

  console.error('[api] Unhandled error:', err);
  res.status(500).json({ message: 'Terjadi kesalahan internal pada server.' });
}

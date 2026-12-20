import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import apiRoutes from './routes/index.js';
import { errorHandler, notFoundHandler } from './utils/errors.js';

const app = express();

app.use(
  cors({
    origin: env.corsOrigins.length === 1 && env.corsOrigins[0] === '*' ? true : env.corsOrigins,
    credentials: true,
  }),
);
app.use(express.json());

app.get('/', (_req, res) => {
  res.json({
    name: 'Firaza Smart Warehouse API',
    status: 'running',
    health: '/api/health',
  });
});

app.use('/api', apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;

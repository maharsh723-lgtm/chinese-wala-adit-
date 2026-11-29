/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  serverExternalPackages: [
    'node:sqlite',
    'better-sqlite3',
    'express',
    'compression',
    'multer',
    'pdf-parse',
    'pdfkit',
    'xlsx',
    'jsonwebtoken',
    'dotenv',
  ],
  turbopack: {},
  webpack(config, { isServer }) {
    if (isServer) {
      const serverExternals = [
        'node:sqlite',
        'better-sqlite3',
        'express',
        'compression',
        'multer',
        'pdf-parse',
        'pdfkit',
        'xlsx',
        'jsonwebtoken',
        'dotenv',
      ];
      config.externals = config.externals || [];
      config.externals.push(...serverExternals);
    }
    return config;
  },
  outputFileTracingIncludes: {
    '/api/**/*': [
      './database.db',
      './server.cjs',
      './db.cjs',
      './src/cryptoHelper.cjs',
      './node_modules/pdf-parse/**/*',
      './node_modules/pdfjs-dist/**/*',
    ],
  },
  async rewrites() {
    return {
      fallback: [
        {
          source: '/:path*',
          destination: '/',
        },
      ],
    };
  },
};

export default nextConfig;

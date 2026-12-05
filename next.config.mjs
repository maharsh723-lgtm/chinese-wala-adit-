/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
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

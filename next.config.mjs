/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Modul native: jangan dibundel
    serverComponentsExternalPackages: ['@node-rs/argon2'],
  },
};

export default nextConfig;

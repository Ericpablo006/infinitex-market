import type { Config } from 'tailwindcss';
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        verde: { DEFAULT: '#174D38', 700: '#174D38', 500: '#347B56', 50: '#EAF2ED' },
        marinho: '#14283B',
        prata: '#B9C2C5',
        fundo: '#F5F7F5',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      borderRadius: { xl: '0.875rem' },
    },
  },
  plugins: [],
};
export default config;

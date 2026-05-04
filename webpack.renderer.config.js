const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');

/** @type {import('webpack').Configuration} */
module.exports = {
  mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',

  // Use 'web' instead of 'electron-renderer'.
  //
  // 'electron-renderer' tells webpack to leave Node.js built-ins (events,
  // buffer, path …) as runtime require() calls — but that breaks because we
  // run with nodeIntegration: false, so require() doesn't exist in the
  // renderer context.
  //
  // 'web' makes webpack bundle (or polyfill) everything, which is exactly
  // what we want for a browser-first SDK like @webex/calling.
  target: 'web',

  entry: './src/renderer/index.ts',
  output: {
    path: path.resolve(__dirname, 'dist/renderer'),
    filename: 'renderer.js',
    clean: true,
  },
  resolve: {
    extensions: ['.ts', '.tsx', '.js'],
    fallback: {
      // The Webex SDK and its dependencies use these — provide polyfills.
      events:       require.resolve('events/'),
      querystring:  require.resolve('querystring-es3/'),
      util:         require.resolve('util/'),

      // stream + buffer are needed by jws/jsonwebtoken (Webex auth layer)
      stream: require.resolve('stream-browserify/'),
      buffer: require.resolve('buffer/'),

      // These are genuinely unused at runtime in a browser context.
      assert:  false,
      crypto:  false,
      fs:      false,
      http:    false,
      https:   false,
      net:     false,
      os:      false,
      path:    false,
      tls:     false,
      url:     require.resolve('url/'),
      zlib:    false,
    },
  },
  module: {
    rules: [
      // Handle TypeScript files in xxh3-ts (imported by @webex/plugin-meetings).
      // Skip type checking for this third-party code to avoid strict type errors.
      // This rule must come BEFORE the main ts-loader rule below.
      {
        test: /xxh3\.ts$/,
        use: {
          loader: 'ts-loader',
          options: {
            transpileOnly: true, // Skip type checking, just transpile
            compilerOptions: {
              target: 'ES2020',
              module: 'ESNext',
            },
          },
        },
      },
      {
        test: /\.tsx?$/,
        use: {
          loader: 'ts-loader',
          options: {
            compilerOptions: {
              target: 'ES2020',
              module: 'ESNext',
              moduleResolution: 'bundler',
              strict: true,
              esModuleInterop: true,
              skipLibCheck: true,
            },
          },
        },
        exclude: /node_modules/,
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },
  plugins: [
    // Inject globals that Node polyfills depend on.
    new webpack.ProvidePlugin({
      process: 'process/browser',
      Buffer: ['buffer', 'Buffer'],
    }),
    new HtmlWebpackPlugin({
      template: './src/renderer/index.html',
      filename: 'index.html',
    }),
  ],
  devtool: 'source-map',
};

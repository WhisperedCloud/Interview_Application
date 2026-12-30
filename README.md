# Interview & Quiz Application

A full-stack platform built with Next.js, allowing administrators to create technical quizzes and users to take them. The platform features an integrated code editor and a secure execution environment to evaluate coding problems against test cases.

## Features

- **Admin Dashboard**: Create, manage, and monitor quizzes and coding questions.
- **Interactive Quiz Player**: A user-friendly interface for candidates to take quizzes and submit answers.
- **In-Browser Code Editor**: Powered by `@monaco-editor/react`, providing a VS Code-like coding experience directly in the browser.
- **Code Execution**: Runs submissions against test cases. With a Judge0 service set up, Python, JavaScript and C run in Judge0's sandbox from the server and private test cases never reach the browser. Without one, Python and JavaScript run inside the candidate's browser for free (no C, and private test cases are loaded into the browser to grade against).
- **Backend & Authentication**: Powered by Supabase for fast, real-time database capabilities and authentication.

## Tech Stack

- **Framework**: [Next.js 14+](https://nextjs.org/) (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **Code Editor**: Monaco Editor (`@monaco-editor/react`)
- **Database & Auth**: [Supabase](https://supabase.com/)
- **Code Execution Engine**: Judge0 CE

## Prerequisites

Before you begin, ensure you have the following installed and set up:
- **Node.js** (v18 or higher recommended)
- **npm** or **yarn**
- A **Supabase** project
- Optional: a **RapidAPI** key for the [Judge0 CE API](https://rapidapi.com/judge0-official/api/judge0-ce), or your own Judge0 server

## Getting Started

### 1. Install Dependencies

Navigate to the project directory and install the required packages:

```bash
npm install
```

### 2. Environment Variables

Create a `.env` file in the root directory (you can copy `.env.example` as a starting point) and add your keys:

```bash
cp .env.example .env
```

Populate the following variables in your `.env` file:

```env
# Supabase Configuration
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key

# App URL (useful for absolute routing or callbacks)
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Required to run code. Server-only, so never prefix it with NEXT_PUBLIC_.
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Code execution (optional). With neither set, Judge0's free public service is used.
RAPIDAPI_KEY=your_rapidapi_judge0_key
JUDGE0_URL=https://your-own-judge0-server
```

*Note: When the Judge0 service is missing, refuses the key or is down, the coding page switches to the in-browser runner by itself. Open `/api/execute` to check the service's status. The tighter test case rules in `supabase_schema.sql` are meant for the Judge0 setup: with the in-browser runner they limit grading to the sample test cases.*

### 3. Run the Development Server

Start the local Next.js development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser to see the application.

## Project Structure

- `src/app/` - Contains the Next.js App Router pages and layouts.
  - `admin/` - Protected routes for administrators to manage quizzes.
  - `quiz/` - Public or user-facing routes for participating in quizzes.
  - `api/` - Next.js Route Handlers (e.g., `/api/execute` for handling code execution requests).
- `src/components/` - Reusable React components (UI elements, layout wrappers).
- `src/lib/` - Utility functions, type definitions, and backend service initializers (e.g., Supabase client, execution logic).

## Scripts

- `npm run dev` - Starts the development server.
- `npm run build` - Builds the application for production.
- `npm run start` - Starts the production server.
- `npm test` - Tests the code runner.
- `npm run lint` - Runs ESLint to catch formatting and code quality issues.

# CareSync – Smart Healthcare & Care Coordination

A connected care platform designed to make healthcare coordination more accessible, organized, and convenient.

## 🌟 About the Project

CareSync is a healthcare-focused application designed to simplify care coordination by bringing patients, caregivers, and essential care-related information together in one platform.

The project aims to improve communication, accessibility, and organization through a centralized digital experience.

## 🎯 Project Objectives

- Simplify coordination between patients and caregivers.
- Provide a centralized platform for care-related activities.
- Make healthcare information more accessible.
- Build an experience that works across web and Android platforms.

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| React.js | Frontend development |
| Vite | Development and build tool |
| Tailwind CSS | UI styling |
| Node.js | Backend runtime |
| Supabase | Database and persistence |
| Leaflet | Interactive maps |
| Capacitor | Android application |
| Vercel | Frontend deployment |
| Render | Backend deployment |

## ✨ Key Project Components

- Responsive web application.
- Backend API and persistent database integration.
- Interactive map integration using Leaflet.
- Android application support through Capacitor.
- Environment-based configuration for deployment.

## 📁 Project Structure

```text
CareSync/
├── android/
├── scripts/
├── server/
├── src/
├── supabase/
│   └── migrations/
├── .env.example
├── capacitor.config.json
├── package.json
├── render.yaml
├── vite.config.js
└── README.md
```

## ⚙️ Getting Started

### Prerequisites

- Node.js and npm
- Git
- A Supabase project for persistent database storage

### 1. Clone the repository

```bash
git clone https://github.com/mahikadesai9000-max/caresync.git
cd caresync
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Refer to `.env.example` and configure the required environment variables for your local setup.

Never commit secret keys or production credentials to GitHub.

### 4. Start the backend

```bash
npm run server
```

### 5. Start the frontend

Open another terminal:

```bash
npm run dev
```

### 6. Build for production

```bash
npm run build
```

## 📱 Android Application

CareSync supports Android builds using Capacitor.

```bash
npm run apk:sync
npm run apk:open
```

You can then build the Android application through Android Studio.

## 🚀 Deployment

- Frontend: Vercel
- Backend: Render
- Database: Supabase

Refer to [DEPLOY.md](DEPLOY.md) for detailed deployment instructions.

## 🔐 Security

- Keep API keys and credentials in environment variables.
- Never expose Supabase service-role keys in frontend code.
- Use appropriate authentication and access controls.
- Avoid sharing real patient information in development or demo environments.

## 🔮 Future Scope

- Enhanced patient and caregiver communication.
- Additional healthcare management capabilities.
- Improved notifications and reminders.
- Further improvements to accessibility and user experience.

## 👩‍💻 Contributors

CareSync was developed as a collaborative project by Group 14.

## 📄 License

This project is currently maintained as an academic/project repository. Add an appropriate open-source license before permitting external reuse.

---

Made with ❤️ to make care more connected.

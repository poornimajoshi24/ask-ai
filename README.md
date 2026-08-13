# Project Overview
This project, **Ask AI**, is designed to leverage artificial intelligence to provide answers, insights, and automated responses to user queries in a conversational manner.

# Problem Statement
In today's fast-paced digital world, users often find it challenging to sift through vast amounts of data to find precise answers. Ask AI solves this problem by providing an intelligent interface that can understand and respond to user questions efficiently.

# Key Features
- Conversational AI interface
- High accuracy in response generation
- Real-time data processing
- Easy integration with other systems
- User-friendly interface

# Tech Stack
- **Frontend:** React, Bootstrap
- **Backend:** Node.js, Express
- **Database:** MongoDB
- **Deployment:** Docker, AWS

# How It Works (High-Level Flow)
1. User submits a query through the interface.
2. The query is processed by the backend server.
3. AI algorithms analyze the question and fetch the appropriate data from the database.
4. The response is sent back to the frontend for display to the user.

# Detailed Folder Structure
```
ask-ai/
├── client/          # Frontend application
│   ├── src/        # Source files
│   ├── public/     # Static files
├── server/         # Backend application
│   ├── controllers/ # Request handling
│   ├── models/      # Database models
│   ├── routes/      # API routes
│   ├── config/      # Configuration files
├── docs/           # Documentation
├── tests/          # Test files
├── docker/         # Docker configuration
└── README.md       # Project documentation
```
- **client/**: Contains the entire frontend application including source files and static assets.
- **server/**: Contains the backend application files, including controllers for handling requests, models for database interactions, and routes for API management.
- **docs/**: Documentation related files.
- **tests/**: All testing-related files to ensure code quality.
- **docker/**: Docker configurations and deployment scripts.

# Setup & Installation Steps
1. Clone the repository:
   ```
   git clone https://github.com/tanishka470/ask-ai.git
   cd ask-ai
   ```
2. Install dependencies:
   - For client:
     ```
     cd client
     npm install
     ```
   - For server:
     ```
     cd server
     npm install
     ```
3. Start the application:
   - For client:
     ```
     npm start
     ```
   - For server:
     ```
     node index.js
     ```

# Environment Variables
```
DATABASE_URL=your_database_url
API_KEY=your_api_key
PORT=your_port
```

# Usage Examples
- **CLI Example:** `node cli.js 'Your question here'`
- **Web Example:** Visit the web application at `http://localhost:3000` and enter your query in the provided input box.



# API Endpoints
- `GET /api/answers`: Fetches answers for a given query.
- `POST /api/ask`: Submits a question to the AI and retrieves the response.

# Contributing Guidelines
We welcome contributions! Please follow these steps:
1. Fork the repository.
2. Create a new branch for your feature.
3. Make your changes and commit them.
4. Push your branch and create a pull request.

# License
This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for more details.

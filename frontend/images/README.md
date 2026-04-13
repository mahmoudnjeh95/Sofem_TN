# Login Page Background Images

## Setup Instructions

1. **Save the background image** provided to this folder with the filename: `login-bg.jpg`

2. **Image Requirements:**
   - Format: JPG, PNG, or WebP
   - Dimensions: Recommended 1920x1080 or higher for best quality
   - File size: Keep under 500KB for optimal loading

3. **Current Configuration:**
   - The login page (`frontend/index.html`) is configured to use `images/login-bg.jpg` as the background
   - The image is set with `background-size: cover` for responsive scaling
   - A semi-transparent dark overlay is applied for better readability of the login form

## File Structure
```
frontend/
├── images/
│   ├── README.md (this file)
│   └── login-bg.jpg (place your background image here)
├── index.html (login page)
└── ...
```

## Preview
Once you save the image, refresh the login page to see:
- Enhanced SOFEM logo with gradient and shadow effects
- Your image as the background with professional overlay
- Improved card styling with glassmorphism effect
- Modern button animations

## Troubleshooting
- If the background image doesn't appear, verify the file is named exactly `login-bg.jpg`
- Check browser console for 404 errors
- Ensure the image is in the correct directory: `frontend/images/`

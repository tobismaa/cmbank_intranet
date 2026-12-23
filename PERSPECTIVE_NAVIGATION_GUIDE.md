# Perspective Navigation - User Guide

## Feature Overview
The self-assessment form now includes intuitive navigation to move between different perspective sections (e.g., Leadership, Technical Skills, Customer Focus, etc.).

## User Interface

### Navigation Buttons
Located above the "Submit Self Assessment" button in the form:

```
┌─────────────────────────────────────────┐
│  ← Previous Perspective  Next Perspective → │
├─────────────────────────────────────────┤
│  Once submitted, this review goes to     │
│  your supervisor.                        │
│  [Submit Self Assessment]                │
└─────────────────────────────────────────┘
```

## Navigation Flow

### Step 1: First Perspective (Initial Load)
```
Perspective 1 of 4: Leadership
├─ Perspective 1: Leadership (ACTIVE)
├─ Parameter 1: [Rating ▼] [Comment box]
├─ Parameter 2: [Rating ▼] [Comment box]
├─ Parameter 3: [Rating ▼] [Comment box]
│
├─ BUTTONS:
│  ← Previous Perspective (HIDDEN)
│  Next Perspective → (VISIBLE - Green)
│  [Submit Self Assessment] (HIDDEN)
```

### Step 2: Middle Perspectives
```
Perspective 2 of 4: Technical Skills
├─ Perspective 2: Technical Skills (ACTIVE)
├─ Parameter 1: [Rating ▼] [Comment box]
├─ Parameter 2: [Rating ▼] [Comment box]
│
├─ BUTTONS:
│  ← Previous Perspective (VISIBLE - Gray)
│  Next Perspective → (VISIBLE - Green)
│  [Submit Self Assessment] (HIDDEN)
```

### Step 3: Final Perspective
```
Perspective 4 of 4: Customer Focus
├─ Perspective 4: Customer Focus (ACTIVE)
├─ Parameter 1: [Rating ▼] [Comment box]
├─ Parameter 2: [Rating ▼] [Comment box]
│
├─ BUTTONS:
│  ← Previous Perspective (VISIBLE - Gray)
│  Next Perspective → (HIDDEN)
│  [Submit Self Assessment] (VISIBLE - Green)
```

## Button Styling

### Previous Perspective Button
- **Style**: Outline/Secondary
- **Color**: Gray/Green border with light background
- **Visibility**: Shows when not on first perspective
- **Action**: Navigates to previous perspective

### Next Perspective Button
- **Style**: Primary
- **Color**: Green background with white text
- **Visibility**: Shows when not on last perspective
- **Action**: Navigates to next perspective

### Submit Self Assessment Button
- **Style**: Primary
- **Color**: Green background with white text
- **Visibility**: Only shows on final perspective
- **Action**: Submits the form and completes the self-assessment

## User Interaction

### How to Use
1. **Starting**: You'll see the first perspective with the Next button visible
2. **Reviewing Each Perspective**:
   - Fill in your ratings and comments for each parameter
   - Use Previous to go back and review earlier perspectives
   - Use Next to move forward to the next perspective
3. **Completing**: On the final perspective, fill in remaining ratings/comments
4. **Submitting**: Click "Submit Self Assessment" to complete your review

### Tips
- ✅ You can navigate back and forth between perspectives
- ✅ All your ratings and comments are automatically saved as you work
- ✅ You don't need to fill everything at once - navigate and return as needed
- ⚠️ Remember to fill in ratings for ALL parameters before submitting
- ⚠️ Comments are optional but recommended for context

## Form Data Preservation

When you navigate between perspectives:
- ✅ All your ratings are saved
- ✅ All your comments are saved
- ✅ Scroll position is restored when you return to a perspective
- ✅ Draft progress is automatically saved

## Validation

Before submission, the system checks:
- ✓ All parameters have a rating selected
- ✓ Ratings are valid according to weight scale
- ✓ Form data is properly formatted

If validation fails, you'll see an error message and can correct it before submitting.

## After Submission

Once you click "Submit Self Assessment":
1. Form is validated
2. All ratings and comments are submitted
3. You're redirected to the self-appraisal section
4. Your supervisor receives the submitted assessment
5. You can view your submission history

---

## Example Navigation Path

```
START
  ↓
Perspective 1: Leadership
  ├─ Fill ratings & comments
  ├─ Click "Next Perspective →"
  ↓
Perspective 2: Technical Skills
  ├─ Fill ratings & comments
  ├─ Click "Next Perspective →"
  ↓
Perspective 3: Communication
  ├─ Fill ratings & comments
  ├─ Click "Next Perspective →"
  ↓
Perspective 4: Customer Focus
  ├─ Fill ratings & comments
  ├─ Click "Submit Self Assessment"
  ↓
SUBMITTED
  ↓
Redirect to Self-Appraisal Section
```

## Keyboard Navigation

- **Tab**: Navigate between form fields
- **Enter/Space**: Click buttons and select options
- **Mouse**: Click Previous/Next/Submit buttons directly

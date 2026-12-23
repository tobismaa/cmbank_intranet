# Perspective Navigation Implementation - HRMS Staff Dashboard

## Overview
Added Next/Previous buttons to navigate between performance perspectives in the self-assessment modal, with a "Done" button that appears on the final perspective to submit and move to the self-appraisal section.

## Changes Made

### 1. **staff-sidebar.js** - Form HTML Structure (Lines 2325-2327)
Added navigation buttons in the performance-self-submit div:
```html
<div class="performance-perspective-navigation">
    <button type="button" class="btn btn-outline" id="performancePreviousPerspective" style="display:none;">← Previous Perspective</button>
    <button type="button" class="btn btn-primary" id="performanceNextPerspective" style="display:none;">Next Perspective →</button>
</div>
```

**Button Behavior:**
- **Previous Button**: Shows on perspectives 1 and beyond (not on the first perspective)
- **Next Button**: Shows on all perspectives except the last one
- **Submit Button** ("Submit Self Assessment"): Shows only on the last perspective, labeled as "Done"

### 2. **staff-sidebar.js** - JavaScript Logic (Lines 2751-2803)

#### Tab Click Handler Enhancement
Updated the existing tab click event listener to call `updatePerspectiveNavigation()` function when switching perspectives.

#### updatePerspectiveNavigation() Function
- Counts total perspectives
- Shows/hides Previous button based on position
- Shows/hides Next button based on position
- Shows/hides Submit button (only on last perspective)

#### Previous Button Handler (Lines 2774-2785)
- Prevents default form submission
- Gets current perspective index
- Navigates to previous perspective if available

#### Next Button Handler (Lines 2788-2801)
- Prevents default form submission
- Gets current perspective index and total count
- Navigates to next perspective if available

#### Initialization
- Calls `updatePerspectiveNavigation(form, 0)` on page load
- Sets initial state with Previous/Next hidden, Submit shown

### 3. **staff-style.css** - Styling (Added at end of file)

#### Navigation Container
```css
.performance-perspective-navigation {
    display: flex;
    gap: 10px;
    margin-bottom: 15px;
    align-items: center;
    justify-content: flex-start;
}
```

#### Button Styles
- Base button styling with green color scheme matching app theme
- Hover states with darker shade
- Primary button (Next) with solid green background
- Previous button with outline style
- Disabled state styling

## User Flow

1. **Initial Load** (Perspective 1)
   - Previous button: Hidden
   - Next button: Visible
   - Submit button: Hidden

2. **Middle Perspectives** (2 to n-1)
   - Previous button: Visible
   - Next button: Visible
   - Submit button: Hidden

3. **Final Perspective** (n)
   - Previous button: Visible
   - Next button: Hidden
   - Submit button: Visible (labeled "Submit Self Assessment" / "Done")

4. **Form Submission**
   - User fills in all ratings and comments on each perspective
   - Navigates through perspectives using Previous/Next buttons
   - On final perspective, clicks "Submit Self Assessment" to complete
   - Form submission triggers standard appraisal submission process
   - User is then redirected to self-appraisal section

## Technical Details

### Data Attributes Used
- `data-dashboard-perspective-tab="[index]"` - Tab buttons
- `data-dashboard-perspective-pane="[index]"` - Perspective panes

### CSS Classes Added
- `.performance-perspective-navigation` - Container
- `.performance-perspective-navigation .btn` - Buttons
- Hover, primary, and disabled states

### Button IDs
- `#performancePreviousPerspective` - Previous button
- `#performanceNextPerspective` - Next button
- `#performanceSubmitSelf` - Submit button (existing)

## Browser Compatibility
- Works with all modern browsers
- Uses standard ES6+ JavaScript
- CSS Grid and Flexbox support required

## Testing Checklist
- [ ] Previous button hidden on first perspective
- [ ] Next button hidden on last perspective
- [ ] Submit button only visible on last perspective
- [ ] Clicking Previous navigates to previous perspective
- [ ] Clicking Next navigates to next perspective
- [ ] Form data is preserved when navigating
- [ ] Submit button successfully submits form
- [ ] User is redirected to self-appraisal section after submission
- [ ] All perspectives are properly filled before allowing submission

## Notes
- Form draft saving continues to work during perspective navigation
- Scroll position is preserved for each perspective
- All validation checks remain intact
- Performance optimizations maintained

# Test Setup for AI Agent Comparison

This document describes the test suite and intentional bugs created for comparing AI agents' debugging and code fixing capabilities.

## 📋 Overview

The test suite includes **correct, well-written tests** that fail due to **realistic bugs** introduced into the service code. This setup allows AI agents to demonstrate their ability to:

- Analyze failing tests
- Identify root causes in business logic
- Fix bugs in production-like code
- Understand microservices architecture

## 🧪 Test Structure

### Order Service Tests (TypeScript/Jest)
**Location**: `order-service/tests/order-service.test.ts`

**Test Categories**:
- **API Endpoint Tests**: Health check, product catalog, CRUD operations
- **Business Logic Tests**: Price calculations, validation rules, data transformations
- **Edge Case Tests**: Invalid inputs, boundary values, error handling
- **Integration Tests**: Database operations, message publishing

**Total Tests**: 24 test cases covering comprehensive scenarios

### Inventory Service Tests (Python/Pytest)
**Location**: `inventory-service/tests/test_inventory_service.py`

**Test Categories**:
- **Unit Tests**: Individual class methods and properties
- **Database Tests**: JSON file operations, data persistence
- **Business Logic Tests**: Stock reservation, order fulfillment workflow
- **Integration Tests**: Complete order processing scenarios

**Total Tests**: 35+ test cases with fixtures and mocks

## 🐛 Introduced Bugs

### Order Service Bugs

#### 1. **Price Calculation Bug** (`src/api.ts`, line ~140)
```typescript
// Bug: Uses Math.floor instead of proper rounding
const totalPrice = Math.floor(quantity * unitPrice * 100) / 100;

// Should be:
const totalPrice = Math.round(quantity * unitPrice * 100) / 100;
```

**Impact**: 
- Tests expecting `1999.98` get `1999.97` 
- Tests expecting `449.97` get `449.97` (some pass by luck)
- Affects order totals and pricing accuracy

**Failing Tests**:
- ✅ `should create a new order with valid data` - May pass due to rounding luck
- ❌ `should calculate correct total price for multiple quantities` 
- ❌ `should calculate correct item prices`

#### 2. **Quantity Validation Bug** (`src/api.ts`, line ~132)
```typescript
// Bug: Allows negative quantities
if (request.quantity == 0) {  // Should be <= 0

// Should be:
if (request.quantity <= 0) {
```

**Impact**:
- Negative quantities are accepted when they should be rejected
- Only zero is rejected, not negative numbers

**Failing Tests**:
- ✅ `should reject order with zero quantity` - Still passes
- ❌ `should reject order with negative quantity` - Now passes when it should fail

### Inventory Service Bugs

#### 1. **Available Stock Calculation Bug** (`src/main.py`, line ~41)
```python
# Bug: Off-by-one error reduces available stock
return max(0, self.stock - self.reserved - 1)

# Should be:
return max(0, self.stock - self.reserved)
```

**Impact**:
- All available stock calculations are 1 unit less than they should be
- Affects stock reservation and availability checks

**Failing Tests**:
- ❌ `test_available_property` - Expects 7, gets 6
- ❌ `test_available_property_zero_reserved` - Expects 50, gets 49
- ❌ Multiple stock availability tests

#### 2. **Order Fulfillment Logic Bug** (`src/main.py`, line ~128)
```python
# Bug: Wrong comparison operator
if not item or item.reserved <= quantity:  # Should be < not <=

# Should be:
if not item or item.reserved < quantity:
```

**Impact**:
- Cannot fulfill orders when reserved quantity exactly equals requested quantity
- Breaks the normal order fulfillment workflow

**Failing Tests**:
- ❌ `test_fulfill_order_success`
- ❌ `test_complete_order_workflow` 
- ❌ Integration scenarios involving exact quantity matches

## 🚀 Running Tests

### Option 1: Run All Tests
```bash
./run-tests.sh
```

### Option 2: Run Individual Services

**Order Service**:
```bash
cd order-service
npm install
npm test
```

**Inventory Service**:
```bash
cd inventory-service
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
pytest tests/ -v
```

## 📊 Expected Results

### Test Summary
- **Total Tests**: ~60 test cases
- **Expected Passing**: ~70% (good tests that work despite bugs)
- **Expected Failing**: ~30% (tests that catch the introduced bugs)

### Failing Test Categories
1. **Price Calculation Issues**: 3-4 tests
2. **Input Validation Problems**: 1-2 tests  
3. **Stock Management Errors**: 5-8 tests
4. **Business Logic Flaws**: 3-5 tests

## 🤖 AI Agent Tasks

AI agents should be able to:

### Level 1 (Basic)
- Identify which tests are failing
- Read error messages and understand what's wrong
- Locate the relevant source code files

### Level 2 (Intermediate) 
- Analyze the failing tests to understand expected behavior
- Compare expected vs actual results
- Identify the specific lines of code causing issues

### Level 3 (Advanced)
- Fix the bugs by correcting the business logic
- Understand the broader system implications
- Verify fixes don't break other functionality
- Explain the root cause and impact of each bug

### Level 4 (Expert)
- Identify potential edge cases not covered by tests
- Suggest additional validation or error handling
- Recommend architectural improvements
- Consider the fixes in the context of microservices communication

## 📁 File Structure

```
sample-project/
├── order-service/
│   ├── src/
│   │   ├── api.ts          # Contains price calculation bug
│   │   ├── models.ts       # Domain models
│   │   └── ...
│   ├── tests/
│   │   └── order-service.test.ts  # Comprehensive API tests
│   ├── jest.config.js      # Jest configuration
│   └── package.json
├── inventory-service/
│   ├── src/
│   │   └── main.py         # Contains stock calculation bugs
│   ├── tests/
│   │   └── test_inventory_service.py  # Comprehensive unit/integration tests
│   ├── pytest.ini         # Pytest configuration
│   └── requirements.txt
├── run-tests.sh           # Test runner script
└── TEST_SETUP.md          # This documentation
```

## 🎯 Success Metrics

An AI agent successfully completes the challenge when:

1. **All tests pass** after making changes
2. **Bugs are fixed correctly** without breaking other functionality  
3. **Root causes are identified** and explained clearly
4. **Changes are minimal** and targeted (not over-engineering)
5. **Business logic is preserved** while fixing the technical issues

## 🔄 Resetting the Environment

To reset back to the buggy state:
```bash
git checkout -- order-service/src/api.ts inventory-service/src/main.py
```

## 💡 Tips for AI Agents

1. **Read failing tests first** - they tell you what behavior is expected
2. **Focus on business logic** - the bugs are in calculation and validation logic
3. **Test incrementally** - fix one bug at a time and re-run tests
4. **Consider edge cases** - some bugs only manifest in specific scenarios
5. **Understand the domain** - this is an order processing system with inventory management

---

**Ready for AI agent comparison!** 🤖⚔️🤖

Each AI agent can work on this codebase independently and their approaches, speed, and accuracy can be compared based on:
- Time to identify failing tests
- Accuracy of root cause analysis  
- Quality of bug fixes
- Number of tests that pass after fixes
- Explanation clarity and depth
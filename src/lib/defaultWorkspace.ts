import { WorkspaceNode } from '../types';

const now = Date.now();

export const DEFAULT_WORKSPACE_NAME = 'c-practice';

export const DEFAULT_WORKSPACE_NODES: WorkspaceNode[] = [
  {
    id: 'file-main-c',
    name: 'main.c',
    path: 'main.c',
    type: 'file',
    isDirty: false,
    updatedAt: now,
    content: `#include <stdio.h>

int factorial(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * factorial(n - 1);
}

int main(void) {
    printf("CCode Studio ready\\n");
    printf("Factorials 1..6:\\n");

    for (int i = 1; i <= 6; i++) {
        printf("  %d! = %d\\n", i, factorial(i));
    }

    return 0;
}
`,
  },
  {
    id: 'folder-examples',
    name: 'examples',
    path: 'examples',
    type: 'folder',
    updatedAt: now,
  },
  {
    id: 'file-calculator-c',
    name: 'calculator.c',
    path: 'examples/calculator.c',
    type: 'file',
    isDirty: false,
    updatedAt: now,
    content: `#include <stdio.h>

int main(void) {
    int a = 18;
    int b = 6;

    printf("a = %d, b = %d\\n", a, b);
    printf("sum  = %d\\n", a + b);
    printf("diff = %d\\n", a - b);
    printf("prod = %d\\n", a * b);
    printf("quot = %d\\n", a / b);
    printf("rem  = %d\\n", a % b);

    return 0;
}
`,
  },
  {
    id: 'file-pointers-c',
    name: 'pointers.c',
    path: 'examples/pointers.c',
    type: 'file',
    isDirty: false,
    updatedAt: now,
    content: `#include <stdio.h>

void swap(int *x, int *y) {
    int temp = *x;
    *x = *y;
    *y = temp;
}

int main(void) {
    int first = 12;
    int second = 47;

    printf("Before swap: %d, %d\\n", first, second);
    swap(&first, &second);
    printf("After swap:  %d, %d\\n", first, second);

    return 0;
}
`,
  },
  {
    id: 'file-arrays-c',
    name: 'arrays.c',
    path: 'examples/arrays.c',
    type: 'file',
    isDirty: false,
    updatedAt: now,
    content: `#include <stdio.h>

int main(void) {
    int nums[5] = {10, 24, 35, 19, 42};
    int sum = 0;
    int max = nums[0];

    for (int i = 0; i < 5; i++) {
        sum += nums[i];
        if (nums[i] > max) {
            max = nums[i];
        }
    }

    printf("Count: %d\\n", 5);
    printf("Sum:   %d\\n", sum);
    printf("Max:   %d\\n", max);
    printf("Avg:   %.2f\\n", sum / 5.0);

    return 0;
}
`,
  },
  {
    id: 'file-math-h',
    name: 'math_utils.h',
    path: 'examples/math_utils.h',
    type: 'file',
    isDirty: false,
    updatedAt: now,
    content: `#ifndef MATH_UTILS_H
#define MATH_UTILS_H

static inline int square(int x) {
    return x * x;
}

static inline int clamp_int(int val, int low, int high) {
    if (val < low) return low;
    if (val > high) return high;
    return val;
}

#endif
`,
  },
];

export const NEW_FILE_TEMPLATE = `#include <stdio.h>

int main(void) {
    printf("Hello from C!\\n");
    return 0;
}
`;

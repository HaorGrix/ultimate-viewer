---
title: Rich preview sample
author: HaorGrix
tags: [markdown, maths, diagrams]
---

# Rich preview

An overview with `inline code`, an [external link](https://example.com/docs) and a local image: ![Architecture sketch](images/architecture.png)

## Code

```js
// Adds two numbers
const total = (a, b) => a + b;
console.log("sum", total(1, 2), 42);
```

```python
def greet(name):
    # Say hello
    return f"hello {name}" if name else None
```

```css
.card > a:hover { color: #336699; margin: 0 4px; }
```

## Maths

Inline maths such as $E = mc^2$ sits in a sentence.

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

```math
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
```

## Diagrams

```mermaid
flowchart LR
    A[Start] --> B{Valid?}
    B -- yes --> C[Render]
    B -- no --> D[Show source]
```

```mermaid
sequenceDiagram
    participant U as User
    participant V as Viewer
    U->>V: Open file
    V-->>U: Rendered preview
```

## Table

| Feature | Library | Offline |
|---|---|---|
| Highlighting | highlight.js | yes |
| Maths | KaTeX | yes |
| Diagrams | Mermaid | yes |

### Closing notes

Everything above is drawn without a network connection.

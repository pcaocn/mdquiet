# Bench notes

Setext heading
--------------

### Signal path

#### Inputs

##### Corner cases

###### Revision

**Gain**, _phase_, ~~obsolete~~ and `V(out)`. A [datasheet](https://example.org/part "Part specs"), a [reference][guide], an <https://example.org>, an escaped \* and 10 &lt; 20.

> Input range is **differential**.
> > Record the common-mode voltage.

- Sweep frequency
  - Save the raw trace
  - [x] Calibrate
  - [ ] Repeat
3. Read the gain
4. Check the phase

---

~~~sh
printf '%s\n' '**literal** | a > b'

  echo done
~~~

    indented **literal**

| Metric | Nominal | Limit |
| :--- | :---: | ---: |
| **Gain** | `42 dB` | ~~44~~ |
| [Guide][guide] | a\|b | |
| Long | 0123456789012345678901234567890123456789 | ≤ 5 |

![Scope trace](trace.png)

![Unavailable plot](missing.png)

[guide]: https://example.org/guide "Test guide"

Break here\
and continue. A soft
line break remains editable.

<span>literal HTML</span>

```mermaid
graph TD
  A --> B
```

End of note.

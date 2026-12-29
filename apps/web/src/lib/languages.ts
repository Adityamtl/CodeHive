import { LANGUAGE_OPTIONS, type LanguageId } from "@codehive/contracts";

import type { LanguageOption } from "@codehive/contracts";

export type { LanguageOption };

export const STARTER_TEMPLATES: Record<LanguageId, string> = {
  javascript: `function pairSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i += 1) {
    const complement = target - nums[i];
    if (seen.has(complement)) {
      return [seen.get(complement), i];
    }
    seen.set(nums[i], i);
  }
  return [];
}

const result = pairSum([2, 7, 11, 15], 9);
console.log(\`Indices: \${result.join(", ")}\`);
`,
  typescript: `function pairSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i += 1) {
    const complement = target - nums[i]!;
    const match = seen.get(complement);
    if (match !== undefined) {
      return [match, i];
    }
    seen.set(nums[i]!, i);
  }
  return [];
}

const result = pairSum([2, 7, 11, 15], 9);
console.log(\`Indices: \${result.join(", ")}\`);
`,
  python: `def pair_sum(nums: list[int], target: int) -> list[int]:
    seen: dict[int, int] = {}
    for index, value in enumerate(nums):
        complement = target - value
        if complement in seen:
            return [seen[complement], index]
        seen[value] = index
    return []


if __name__ == "__main__":
    result = pair_sum([2, 7, 11, 15], 9)
    print("Indices:", ", ".join(str(index) for index in result))
`,
  cpp: `#include <iostream>
#include <unordered_map>
#include <vector>

int main() {
    std::vector<int> nums = {2, 7, 11, 15};
    int target = 9;
    std::unordered_map<int, int> seen;

    for (int i = 0; i < static_cast<int>(nums.size()); ++i) {
        auto match = seen.find(target - nums[i]);
        if (match != seen.end()) {
            std::cout << "Indices: " << match->second << ", " << i << std::endl;
            return 0;
        }
        seen[nums[i]] = i;
    }

    std::cout << "No pair found" << std::endl;
    return 0;
}
`,
  java: `import java.util.HashMap;
import java.util.Map;

public class Main {
    public static void main(String[] args) {
        int[] nums = {2, 7, 11, 15};
        int target = 9;
        Map<Integer, Integer> seen = new HashMap<>();

        for (int i = 0; i < nums.length; i++) {
            Integer match = seen.get(target - nums[i]);
            if (match != null) {
                System.out.println("Indices: " + match + ", " + i);
                return;
            }
            seen.put(nums[i], i);
        }

        System.out.println("No pair found");
    }
}
`,
  c: `#include <stdio.h>

int main(void) {
    int nums[] = {2, 7, 11, 15};
    int target = 9;
    int count = (int)(sizeof(nums) / sizeof(nums[0]));

    for (int i = 0; i < count; i++) {
        for (int j = i + 1; j < count; j++) {
            if (nums[i] + nums[j] == target) {
                printf("Indices: %d, %d\\n", i, j);
                return 0;
            }
        }
    }

    printf("No pair found\\n");
    return 0;
}
`,
  go: `package main

import "fmt"

func pairSum(nums []int, target int) (int, int) {
	seen := make(map[int]int)
	for i, value := range nums {
		if match, ok := seen[target-value]; ok {
			return match, i
		}
		seen[value] = i
	}
	return -1, -1
}

func main() {
	left, right := pairSum([]int{2, 7, 11, 15}, 9)
	fmt.Printf("Indices: %d, %d\\n", left, right)
}
`,
  rust: `use std::collections::HashMap;

fn pair_sum(nums: &[i32], target: i32) -> Option<(usize, usize)> {
    let mut seen: HashMap<i32, usize> = HashMap::new();

    for (index, &value) in nums.iter().enumerate() {
        if let Some(&match_index) = seen.get(&(target - value)) {
            return Some((match_index, index));
        }
        seen.insert(value, index);
    }

    None
}

fn main() {
    match pair_sum(&[2, 7, 11, 15], 9) {
        Some((left, right)) => println!("Indices: {}, {}", left, right),
        None => println!("No pair found"),
    }
}
`,
};

export const LANGUAGE_META: Record<
  LanguageId,
  { label: string; extension: string; short: string; accent: string }
> = {
  javascript: { label: "JavaScript", extension: "js", short: "JS", accent: "#facc15" },
  typescript: { label: "TypeScript", extension: "ts", short: "TS", accent: "#60a5fa" },
  python: { label: "Python", extension: "py", short: "PY", accent: "#38bdf8" },
  cpp: { label: "C++", extension: "cpp", short: "C++", accent: "#a78bfa" },
  java: { label: "Java", extension: "java", short: "JV", accent: "#fb923c" },
  c: { label: "C", extension: "c", short: "C", accent: "#94a3b8" },
  go: { label: "Go", extension: "go", short: "GO", accent: "#22d3ee" },
  rust: { label: "Rust", extension: "rs", short: "RS", accent: "#fb7185" },
};

export function getLanguageLabel(language: string): string {
  return LANGUAGE_META[language as LanguageId]?.label ?? language;
}

export function getLanguageMeta(language: LanguageId) {
  return LANGUAGE_META[language];
}

export function getStarterTemplate(language: LanguageId): string {
  return STARTER_TEMPLATES[language];
}

export const LANGUAGE_CHOICES = LANGUAGE_OPTIONS;

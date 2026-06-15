const LanguageDetect = require("languagedetect");
const langdetect = new LanguageDetect();

const LANG_MAP = {
  "python": "python",
  "javascript": "javascript",
  "typescript": "typescript",
  "java": "java",
  "go": "go",
  "rust": "rust",
  "c": "c",
  "c++": "cpp",
  "c#": "csharp",
  "ruby": "ruby",
  "php": "php",
  "swift": "swift",
  "kotlin": "kotlin",
  "sql": "sql",
  "bash": "shell",
  "shell": "shell",
  "powershell": "shell",
  "html": "html",
  "css": "css",
  "json": "json",
  "yaml": "yaml",
  "xml": "xml",
};

function detectLanguage(code) {
  const hasShebang = code.startsWith("#!");
  const firstLine = hasShebang ? code.split("\n")[0].toLowerCase() : "";

  if (firstLine.includes("python")) return "python";
  if (firstLine.includes("bash") || firstLine.includes("/sh")) return "shell";
  if (firstLine.includes("node")) return "javascript";
  if (firstLine.includes("php")) return "php";
  if (firstLine.includes("ruby")) return "ruby";

  if (/\binterface\s+\w+/m.test(code) || /\btype\s+\w+\s*=/m.test(code)) {
    return "typescript";
  }

  if (/#include\s*<[^>]+>/.test(code)) {
    if (/\bstd::\b/.test(code) || /\bclass\s+\w+/.test(code) || /\biostream\b/.test(code) || /\bvector\b/.test(code)) {
      return "cpp";
    }
    return "c";
  }

  if (/\b(import|from)\s+\w+/.test(code) && /:\s*$/m.test(code) && !/\bfunction\b/.test(code) && !/\bvar\b|\bconst\b|\blet\b/.test(code)) {
    return "python";
  }
  if (/def\s+\w+\s*\(/.test(code) && /:\s*$/m.test(code)) {
    return "python";
  }

  if (/\bfunction\s+\w+\s*\(/.test(code) || /\bconst\s+\w+\s*=/.test(code) || /\bconsole\.log\b/.test(code) || /\b=>\s*\(/.test(code)) {
    if (/\b:\s*(string|number|boolean|any|void|never|unknown)\b/.test(code) || /<\w+>\s*\(/.test(code)) {
      return "typescript";
    }
    return "javascript";
  }

  if (/\bpublic\s+(static\s+)?(void|int|String|boolean)\b/.test(code) || /\bSystem\.out\.print/.test(code) || /\bpublic\s+class\b/.test(code) && /\bvoid\s+main\b/.test(code)) {
    return "java";
  }

  if (/\bfunc\s+\w+\s*\(/.test(code) || /\bpackage\s+main\b/.test(code)) {
    return "go";
  }

  if (/\bfn\s+\w+\s*\(/.test(code) || /\blet\s+mut\b/.test(code) || /\bprintln!\(/.test(code) || /\bimpl\s+\w+/.test(code)) {
    return "rust";
  }

  if (/\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bCREATE\s+TABLE\b/i.test(code)) {
    return "sql";
  }

  if (/<\?php/.test(code) || /\becho\s+["']/.test(code)) {
    return "php";
  }

  if (/using\s+System\b/.test(code) || /\bpublic\s+class\s+\w+/.test(code) && /\bnamespace\b/.test(code)) {
    return "csharp";
  }

  const results = langdetect.detect(code, 3);
  for (const [name, prob] of results) {
    const mapped = LANG_MAP[name.toLowerCase()];
    if (mapped && prob > 0.1) {
      return mapped;
    }
  }

  return "other";
}

module.exports = { detectLanguage };

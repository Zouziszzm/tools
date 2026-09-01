class Brewman < Formula
  desc "Cross-platform nvim-style cleaner for system packages and node_modules"
  homepage "https://github.com/Zouziszzm/tools/tree/main/brewman"
  url "https://github.com/Zouziszzm/tools/archive/refs/tags/brewman-v1.2.0.tar.gz"
  sha256 "REPLACE_ME"
  license "MIT"
  head "https://github.com/Zouziszzm/tools.git", branch: "main"

  depends_on "node"

  def install
    cd "brewman" do
      system "npm", "ci"
      system "npm", "run", "build"

      libexec.install Dir["*"]
      (bin/"brewman").write <<~EOS
        #!/bin/bash
        exec "#{Formula["node"].opt_bin}/node" "#{libexec}/dist/bin/brewman.js" "$@"
      EOS
    end
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/brewman --version")
  end
end

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract CyberChain is ERC1155, Ownable {

    // ERC-1155 asset IDs
    uint256 public constant CYBERCOIN = 1;
    uint256 public constant NETWORKING_BADGE = 101;
    uint256 public constant SOC_BADGE = 102;
    uint256 public constant DFIR_BADGE = 103;
    uint256 public constant ADVANCED_SOC_BADGE = 104;
    uint256 public constant SOC_ACCESS_PASS = 201;
    uint256 public constant SOC_ACCESS_PRICE = 200;

    // Learning path IDs (not token IDs)
    uint256 public constant FOUNDATIONS_PATH = 1;
    uint256 public constant ADVANCED_SOC_PATH = 2;
    uint256 public nextCertificateId = 10001;

    struct Challenge {
        string title;
        uint256 reward;
        uint256 badgeId;
        bool premium;
    }

    struct Certificate {
        address student;
        uint256 pathId;
        uint256 issuedAt;
    }

    mapping(uint256 => Challenge) public challenges;
    uint256[] private challengeIds;
    mapping(address => mapping(uint256 => bool)) public completed;

    mapping(uint256 => Certificate) public certificates;
    mapping(address => mapping(uint256 => uint256)) public certificateOf;

    event ChallengeCreated(uint256 indexed challengeId, string title,
        uint256 reward, uint256 badgeId, bool premium);

    event CompletionApproved(address indexed student,
        uint256 indexed challengeId, uint256 reward, uint256 badgeId);

    event AccessPurchased(address indexed student, uint256 price);

    event CertificateIssued(address indexed student,
        uint256 indexed pathId, uint256 indexed certificateId);

    constructor() ERC1155("") Ownable(msg.sender) {
        _createChallenge(1, "Networking Fundamentals", 50, NETWORKING_BADGE, false);
        _createChallenge(2, "SOC Operations", 100, SOC_BADGE, false);
        _createChallenge(3, "Digital Forensics", 150, DFIR_BADGE, false);
        _createChallenge(4, "Advanced SOC Investigations", 200, ADVANCED_SOC_BADGE, true);
    }

    // Administrator: register a challenge.
    function createChallenge(
        uint256 challengeId,
        string calldata title,
        uint256 reward,
        uint256 badgeId,
        bool premium
    ) external onlyOwner {
        _createChallenge(challengeId, title, reward, badgeId, premium);
    }

    function _createChallenge(
        uint256 challengeId,
        string memory title,
        uint256 reward,
        uint256 badgeId,
        bool premium
    ) internal {
        require(challengeId != 0, "Invalid challenge ID");
        require(challenges[challengeId].reward == 0, "Challenge exists");
        require(bytes(title).length > 0, "Title required");
        require(reward > 0, "Invalid reward");
        require(
            badgeId >= NETWORKING_BADGE && badgeId <= ADVANCED_SOC_BADGE,
            "Invalid badge"
        );

        challenges[challengeId] = Challenge(title, reward, badgeId, premium);
        challengeIds.push(challengeId);
        emit ChallengeCreated(challengeId, title, reward, badgeId, premium);
    }

    function getChallengeIds() external view returns (uint256[] memory) {
        return challengeIds;
    }

    // Administrator: approve an off-chain verified completion.
    function approveCompletion(address student, uint256 challengeId)
        external onlyOwner
    {
        require(student != address(0), "Invalid student");

        Challenge storage challenge = challenges[challengeId];

        require(challenge.reward > 0, "Invalid challenge");
        require(!completed[student][challengeId], "Already completed");

        if (challenge.premium) {
            require(hasAccess(student), "Access pass required");
        }

        completed[student][challengeId] = true;

        // Mint the reward and the badge in a single batch when the
        // student does not already hold the achievement.
        if (balanceOf(student, challenge.badgeId) == 0) {
            uint256[] memory ids = new uint256[](2);
            uint256[] memory amounts = new uint256[](2);
            ids[0] = CYBERCOIN;
            ids[1] = challenge.badgeId;
            amounts[0] = challenge.reward;
            amounts[1] = 1;
            _mintBatch(student, ids, amounts, "");
        } else {
            _mint(student, CYBERCOIN, challenge.reward, "");
        }

        emit CompletionApproved(
            student, challengeId, challenge.reward, challenge.badgeId
        );
    }

    // Student: exchange CyberCoins for permanent training access.
    function purchaseAccess() external {
        require(!hasAccess(msg.sender), "Access already purchased");
        require(
            balanceOf(msg.sender, CYBERCOIN) >= SOC_ACCESS_PRICE,
            "Insufficient CyberCoins"
        );

        _burn(msg.sender, CYBERCOIN, SOC_ACCESS_PRICE);
        _mint(msg.sender, SOC_ACCESS_PASS, 1, "");

        emit AccessPurchased(msg.sender, SOC_ACCESS_PRICE);
    }

    function hasAccess(address student) public view returns (bool) {
        return student != address(0)
            && balanceOf(student, SOC_ACCESS_PASS) > 0;
    }

    // Certificate requirements for the two built-in learning paths.
    function isPathComplete(address student, uint256 pathId)
        public view returns (bool)
    {
        if (pathId == FOUNDATIONS_PATH) {
            return completed[student][1]
                && completed[student][2]
                && completed[student][3];
        }

        if (pathId == ADVANCED_SOC_PATH) {
            return hasAccess(student)
                && completed[student][2]
                && completed[student][4];
        }

        return false;
    }

    // Student: claim a unique certificate after completing a path.
    function claimCertificate(uint256 pathId) external {
        require(
            pathId == FOUNDATIONS_PATH || pathId == ADVANCED_SOC_PATH,
            "Invalid path"
        );
        require(isPathComplete(msg.sender, pathId), "Path not completed");
        require(certificateOf[msg.sender][pathId] == 0, "Certificate already issued");

        uint256 certificateId = nextCertificateId++;

        certificates[certificateId] = Certificate(
            msg.sender, pathId, block.timestamp
        );

        certificateOf[msg.sender][pathId] = certificateId;
        _mint(msg.sender, certificateId, 1, "");

        emit CertificateIssued(msg.sender, pathId, certificateId);
    }

    // Anyone: verify a certificate against the contract's records.
    function verifyCertificate(uint256 certificateId)
        external view
        returns (bool valid, address student, uint256 pathId, uint256 issuedAt)
    {
        Certificate memory certificate = certificates[certificateId];

        if (certificate.student == address(0)) {
            return (false, address(0), 0, 0);
        }

        valid = balanceOf(certificate.student, certificateId) == 1;
        return (valid, certificate.student, certificate.pathId, certificate.issuedAt);
    }

    // Only CyberCoins are transferable between accounts.
    // This applies to both single and batch transfers.
    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override {
        if (from != address(0) && to != address(0)) {
            for (uint256 i = 0; i < ids.length; i++) {
                require(ids[i] == CYBERCOIN, "Asset is non-transferable");
            }
        }

        super._update(from, to, ids, values);
    }

    // Optional metadata URI for future wallet/explorer integration.
    function setMetadataURI(string calldata newURI) external onlyOwner {
        _setURI(newURI);
    }
}

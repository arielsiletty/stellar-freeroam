#![no_std]
//! Ballot template: a two-option poll with one vote per address.
//!
//! `vote` requires the voter's authorization and accepts option 1 or 2.
//! `get_counts` returns both tallies; `get_count` returns one tally as a scalar
//! for simple read-only display. `get_question`, `get_option_a` and
//! `get_option_b` expose the immutable ballot metadata.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, String};

const MAX_TEXT_BYTES: u32 = 64;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Question,
    OptionA,
    OptionB,
    CountA,
    CountB,
    Voted(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VoteCounts {
    pub option_a: i128,
    pub option_b: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum BallotError {
    EmptyQuestion = 1,
    EmptyOption = 2,
    TextTooLong = 3,
    InvalidOption = 4,
    AlreadyVoted = 5,
    Overflow = 6,
    NotInitialized = 7,
}

#[contract]
pub struct Ballot;

#[contractimpl]
impl Ballot {
    pub fn __constructor(
        env: Env,
        question: String,
        option_a: String,
        option_b: String,
    ) -> Result<(), BallotError> {
        validate_text(&question, BallotError::EmptyQuestion)?;
        validate_text(&option_a, BallotError::EmptyOption)?;
        validate_text(&option_b, BallotError::EmptyOption)?;
        env.storage().instance().set(&DataKey::Question, &question);
        env.storage().instance().set(&DataKey::OptionA, &option_a);
        env.storage().instance().set(&DataKey::OptionB, &option_b);
        env.storage().instance().set(&DataKey::CountA, &0i128);
        env.storage().instance().set(&DataKey::CountB, &0i128);
        Ok(())
    }

    pub fn vote(env: Env, voter: Address, option: i128) -> Result<i128, BallotError> {
        voter.require_auth();
        if option != 1 && option != 2 {
            return Err(BallotError::InvalidOption);
        }
        let voted_key = DataKey::Voted(voter.clone());
        if env.storage().persistent().has(&voted_key) {
            return Err(BallotError::AlreadyVoted);
        }
        env.storage().persistent().set(&voted_key, &true);

        if option == 1 {
            let count: i128 = env.storage().instance().get(&DataKey::CountA).unwrap_or(0);
            let next = count.checked_add(1).ok_or(BallotError::Overflow)?;
            env.storage().instance().set(&DataKey::CountA, &next);
            Ok(next)
        } else {
            let count: i128 = env.storage().instance().get(&DataKey::CountB).unwrap_or(0);
            let next = count.checked_add(1).ok_or(BallotError::Overflow)?;
            env.storage().instance().set(&DataKey::CountB, &next);
            Ok(next)
        }
    }

    pub fn get_counts(env: Env) -> VoteCounts {
        VoteCounts {
            option_a: env.storage().instance().get(&DataKey::CountA).unwrap_or(0),
            option_b: env.storage().instance().get(&DataKey::CountB).unwrap_or(0),
        }
    }

    pub fn get_count(env: Env, option: i128) -> i128 {
        if option == 1 {
            env.storage().instance().get(&DataKey::CountA).unwrap_or(0)
        } else if option == 2 {
            env.storage().instance().get(&DataKey::CountB).unwrap_or(0)
        } else {
            0
        }
    }

    pub fn get_question(env: Env) -> Result<String, BallotError> {
        env.storage()
            .instance()
            .get(&DataKey::Question)
            .ok_or(BallotError::NotInitialized)
    }

    pub fn get_option_a(env: Env) -> Result<String, BallotError> {
        env.storage()
            .instance()
            .get(&DataKey::OptionA)
            .ok_or(BallotError::NotInitialized)
    }

    pub fn get_option_b(env: Env) -> Result<String, BallotError> {
        env.storage()
            .instance()
            .get(&DataKey::OptionB)
            .ok_or(BallotError::NotInitialized)
    }
}

fn validate_text(text: &String, empty_error: BallotError) -> Result<(), BallotError> {
    let len = text.len();
    if len == 0 {
        return Err(empty_error);
    }
    if len > MAX_TEXT_BYTES {
        return Err(BallotError::TextTooLong);
    }
    Ok(())
}

#[cfg(test)]
mod test;
